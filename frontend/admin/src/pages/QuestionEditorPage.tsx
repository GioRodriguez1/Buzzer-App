import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Plus, Trash2, ChevronUp, ChevronDown, Download } from 'lucide-react';
import { api } from '../lib/api';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Card, CardContent, CardHeader } from '../components/ui/card';

type QuestionType =
  | 'multiple_choice'
  | 'true_false'
  | 'fill_in_the_blank'
  | 'multi_select'
  | 'click_region'
  | 'numeric_estimate';
type GradingType = 'ACCURACY' | 'COMPLETENESS';

// The one canonical embedded-image shape (backend schemas/admin.py): data is raw base64, never
// a "data:" URI, so contentType is the only place the MIME type lives. Used for prompt_image,
// each option's image, and click_region's config.image.
interface ImageValue { data: string; contentType: string }

interface Question {
  id: number;
  type: QuestionType;
  grading_type: GradingType;
  prompt: string;
  prompt_image: ImageValue | null;
  config: Record<string, unknown>;
  answer_data: Record<string, unknown>;
  time_limit_seconds: number;
  points_value: number;
  order_index: number;
}

interface Game { id: number; title: string }

// ---- image upload helpers ----

const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB — matches the backend's validate_structure cap

// FileReader.readAsDataURL() returns a full "data:<mime>;base64,<data>" URI — strip the prefix
// to get the raw base64 payload this app stores everywhere (never the URI itself).
function readImageFile(file: File): Promise<ImageValue> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const commaIndex = result.indexOf(',');
      if (commaIndex === -1) {
        reject(new Error('Could not read the selected file.'));
        return;
      }
      resolve({ contentType: file.type, data: result.slice(commaIndex + 1) });
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

// Client-side size/content-type check so an obviously-bad file never round-trips to the server —
// validate_structure is the real gate, this just avoids the wasted request.
async function pickImageFile(file: File): Promise<ImageValue> {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    throw new Error('Unsupported file type — use PNG, JPEG, GIF, or WebP.');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('Image is too large — max 5 MB.');
  }
  return readImageFile(file);
}

function toDataUri(image: ImageValue | null | undefined): string | null {
  return image ? `data:${image.contentType};base64,${image.data}` : null;
}

// Renders one config.options[] item for the read-only question list — either its text, or a
// small thumbnail, whichever the item is. Also tolerates a plain string (a pre-T8 row).
function OptionPreview({ item }: { item: unknown }) {
  if (typeof item === 'string') return <>{item}</>;
  const raw = item as { type?: string; value?: string; data?: string; contentType?: string } | undefined;
  if (raw?.type === 'image' && raw.data && raw.contentType) {
    return <img src={`data:${raw.contentType};base64,${raw.data}`} alt="" className="h-6 w-6 rounded border border-slate-600 object-cover inline-block align-middle" />;
  }
  return <>{raw?.value ?? ''}</>;
}

// ---- helpers for building config/answer_data per type ----

interface McOption {
  kind: 'text' | 'image';
  text: string;
  image: ImageValue | null;
  points: number;
}

function optionToConfigItem(o: McOption): Record<string, unknown> {
  return o.kind === 'image' && o.image
    ? { type: 'image', data: o.image.data, contentType: o.image.contentType }
    : { type: 'text', value: o.text };
}

// Reads one config.options[] item back into form state. Also tolerates a plain string — an
// existing row saved before this feature shipped, not yet re-saved through this editor.
function configItemToOption(item: unknown, points: number): McOption {
  if (typeof item === 'string') {
    return { kind: 'text', text: item, image: null, points };
  }
  const raw = item as { type?: string; value?: string; data?: string; contentType?: string } | undefined;
  if (raw?.type === 'image' && raw.data && raw.contentType) {
    return { kind: 'image', text: '', image: { data: raw.data, contentType: raw.contentType }, points };
  }
  return { kind: 'text', text: raw?.value ?? '', image: null, points };
}

function buildMcPayload(options: McOption[], _grading: GradingType) {
  return {
    config: { options: options.map(optionToConfigItem) },
    answer_data: { answer_points: options.map((o) => o.points) },
  };
}

function buildTfPayload(truePoints: number, falsePoints: number) {
  return {
    config: {},
    answer_data: { answer_points: { true: truePoints, false: falsePoints } },
  };
}

function buildMsPayload(options: McOption[]) {
  return {
    config: { options: options.map(optionToConfigItem) },
    answer_data: { answer_points: options.map((o) => o.points) },
  };
}

interface FibAnswer { text: string; points: number }

function buildFibPayload(answers: FibAnswer[], editDistance: number) {
  return {
    config: {},
    answer_data: {
      acceptedAnswers: answers.map((a) => a.text),
      answerPoints: answers.map((a) => a.points),
      editDistance,
    },
  };
}

// ---- QuestionForm subcomponent ----

interface FormState {
  type: QuestionType;
  grading: GradingType;
  prompt: string;
  promptImage: ImageValue | null;
  timeLimitSeconds: number;
  pointsValue: number;
  // multiple_choice
  mcOptions: McOption[];
  // true_false
  tfTruePoints: number;
  tfFalsePoints: number;
  // fill_in_the_blank
  fibAnswers: FibAnswer[];
  fibEditDistance: number;
  // multi_select
  msOptions: McOption[];
  // click_region
  clickImage: ImageValue | null;
  clickTargetX: number;
  clickTargetY: number;
  clickFullRadius: number;
  clickPartialRadius: number;
  clickPartialRatio: number;
  // numeric_estimate
  numericUnit: string;
  numericCorrectValue: number;
  numericFullTolerance: number;
  numericPartialTolerance: number;
  numericPartialRatio: number;
}

const emptyTextOption = (points: number): McOption => ({ kind: 'text', text: '', image: null, points });

const defaultForm = (): FormState => ({
  type: 'multiple_choice',
  grading: 'ACCURACY',
  prompt: '',
  promptImage: null,
  timeLimitSeconds: 30,
  pointsValue: 1,
  mcOptions: [emptyTextOption(1), emptyTextOption(0)],
  tfTruePoints: 1,
  tfFalsePoints: 0,
  fibAnswers: [{ text: '', points: 1 }],
  fibEditDistance: 0,
  msOptions: [emptyTextOption(1), emptyTextOption(1)],
  clickImage: null,
  clickTargetX: 0.5,
  clickTargetY: 0.5,
  clickFullRadius: 0.03,
  clickPartialRadius: 0.08,
  clickPartialRatio: 0.5,
  numericUnit: '',
  numericCorrectValue: 0,
  numericFullTolerance: 0,
  numericPartialTolerance: 1,
  numericPartialRatio: 0.5,
});

function questionToForm(q: Question): FormState {
  const base: FormState = {
    ...defaultForm(),
    type: q.type,
    grading: q.grading_type,
    prompt: q.prompt,
    timeLimitSeconds: q.time_limit_seconds,
    pointsValue: q.points_value,
    promptImage: q.prompt_image,
  };
  if (q.type === 'multiple_choice') {
    const opts = (q.config['options'] as unknown[]) ?? [];
    const pts = (q.answer_data['answer_points'] as number[]) ?? [];
    base.mcOptions = opts.map((item, i) => configItemToOption(item, pts[i] ?? 0));
  } else if (q.type === 'true_false') {
    const ap = q.answer_data['answer_points'] as { true: number; false: number } | undefined;
    base.tfTruePoints = ap?.true ?? 1;
    base.tfFalsePoints = ap?.false ?? 0;
  } else if (q.type === 'fill_in_the_blank') {
    const accepted = (q.answer_data['acceptedAnswers'] as string[]) ?? [];
    const pts = (q.answer_data['answerPoints'] as number[]) ?? [];
    base.fibAnswers = accepted.length
      ? accepted.map((text, i) => ({ text, points: pts[i] ?? 1 }))
      : [{ text: '', points: 1 }];
    base.fibEditDistance = (q.answer_data['editDistance'] as number) ?? 0;
  } else if (q.type === 'multi_select') {
    const opts = (q.config['options'] as unknown[]) ?? [];
    const pts = (q.answer_data['answer_points'] as number[]) ?? [];
    base.msOptions = opts.length
      ? opts.map((item, i) => configItemToOption(item, pts[i] ?? 1))
      : [emptyTextOption(1), emptyTextOption(1)];
  } else if (q.type === 'click_region') {
    base.clickImage = (q.config['image'] as ImageValue | undefined) ?? null;
    const target = q.answer_data['target'] as { x: number; y: number } | undefined;
    base.clickTargetX = target?.x ?? 0.5;
    base.clickTargetY = target?.y ?? 0.5;
    base.clickFullRadius = (q.answer_data['fullCreditRadius'] as number) ?? 0.03;
    base.clickPartialRadius = (q.answer_data['partialCreditRadius'] as number) ?? 0.08;
    base.clickPartialRatio = (q.answer_data['partialCreditRatio'] as number) ?? 0.5;
  } else if (q.type === 'numeric_estimate') {
    base.numericUnit = (q.config['unit'] as string) ?? '';
    base.numericCorrectValue = (q.answer_data['correctValue'] as number) ?? 0;
    base.numericFullTolerance = (q.answer_data['fullCreditTolerance'] as number) ?? 0;
    base.numericPartialTolerance = (q.answer_data['partialCreditTolerance'] as number) ?? 1;
    base.numericPartialRatio = (q.answer_data['partialCreditRatio'] as number) ?? 0.5;
  }
  return base;
}

function isOptionFilled(o: McOption): boolean {
  return o.kind === 'image' ? o.image !== null : o.text.trim() !== '';
}

function formToPayload(form: FormState) {
  let config: Record<string, unknown> = {};
  let answer_data: Record<string, unknown> = {};
  if (form.type === 'multiple_choice') {
    // Filter blanks like multi_select already does (isOptionFilled below) — T8's new per-item
    // shape check hard-rejects an empty text option server-side, where pre-T8 it was silently
    // accepted; the default new-question form starts with two blank options, so saving it
    // untouched would otherwise 422 with a raw "options[0] must have a non-empty value" error.
    const p = buildMcPayload(form.mcOptions.filter(isOptionFilled), form.grading);
    config = p.config;
    answer_data = p.answer_data;
  } else if (form.type === 'true_false') {
    const p = buildTfPayload(form.tfTruePoints, form.tfFalsePoints);
    config = p.config;
    answer_data = p.answer_data;
  } else if (form.type === 'multi_select') {
    const p = buildMsPayload(form.msOptions.filter(isOptionFilled));
    config = p.config;
    answer_data = p.answer_data;
  } else if (form.type === 'click_region') {
    config = form.clickImage ? { image: form.clickImage } : {};
    answer_data =
      form.grading === 'ACCURACY'
        ? {
            target: { x: form.clickTargetX, y: form.clickTargetY },
            fullCreditRadius: form.clickFullRadius,
            partialCreditRadius: form.clickPartialRadius,
            partialCreditRatio: form.clickPartialRatio,
          }
        : {};
  } else if (form.type === 'numeric_estimate') {
    config = form.numericUnit.trim() ? { unit: form.numericUnit.trim() } : {};
    answer_data =
      form.grading === 'ACCURACY'
        ? {
            correctValue: form.numericCorrectValue,
            fullCreditTolerance: form.numericFullTolerance,
            partialCreditTolerance: form.numericPartialTolerance,
            partialCreditRatio: form.numericPartialRatio,
          }
        : {};
  } else {
    const p = buildFibPayload(form.fibAnswers.filter((a) => a.text.trim()), form.fibEditDistance);
    config = p.config;
    answer_data = p.answer_data;
  }
  const points_value =
    // click_region/numeric_estimate have no sub-option array to derive points from — always
    // whatever's typed into the Points value field, under either grading mode.
    form.type === 'click_region' || form.type === 'numeric_estimate'
      ? form.pointsValue
      : form.grading === 'COMPLETENESS'
      ? form.pointsValue
      : form.type === 'multiple_choice'
      ? Math.max(0, ...form.mcOptions.map((o) => o.points))
      : form.type === 'true_false'
      ? Math.max(form.tfTruePoints, form.tfFalsePoints)
      : form.type === 'multi_select'
      ? form.msOptions.reduce((sum, o) => sum + (o.points > 0 ? o.points : 0), 0)
      : Math.max(0, ...form.fibAnswers.map((a) => a.points));
  return {
    type: form.type,
    grading_type: form.grading,
    prompt: form.prompt,
    prompt_image: form.promptImage,
    config,
    answer_data,
    time_limit_seconds: form.timeLimitSeconds,
    points_value,
  };
}

function ClickRegionPicker({
  image,
  x,
  y,
  onPick,
}: {
  image: ImageValue | null;
  x: number;
  y: number;
  onPick: (x: number, y: number) => void;
}) {
  const [failed, setFailed] = useState(false);
  const dataUri = toDataUri(image);

  useEffect(() => {
    setFailed(false);
  }, [dataUri]);

  if (!dataUri) {
    return <p className="text-slate-500 text-xs">Upload an image to place the target.</p>;
  }
  if (failed) {
    return (
      <p className="text-red-400 text-xs">
        This image couldn't be loaded — please choose another file.{' '}
        <button
          type="button"
          onClick={() => setFailed(false)}
          className="underline hover:text-red-300"
        >
          Retry
        </button>
      </p>
    );
  }
  function handleClick(e: React.MouseEvent<HTMLImageElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    onPick(Math.min(1, Math.max(0, px)), Math.min(1, Math.max(0, py)));
  }
  return (
    <div className="relative inline-block max-w-full">
      <img
        src={dataUri}
        onClick={handleClick}
        onError={() => setFailed(true)}
        className="max-w-full rounded-lg border border-slate-600 cursor-crosshair"
        alt="Click to place the target"
      />
      <div
        className="absolute w-3 h-3 -ml-1.5 -mt-1.5 rounded-full bg-red-500 border-2 border-white pointer-events-none"
        style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
      />
    </div>
  );
}

// Shared by the multiple_choice and multi_select option rows: a text/image toggle plus whichever
// input the chosen kind needs. Points, delete and reorder stay per-block (mc/ms differ there).
function OptionContentEditor({
  option,
  onChange,
  fieldKey,
  imageError,
  onFile,
}: {
  option: McOption;
  onChange: (next: McOption) => void;
  fieldKey: string;
  imageError: { field: string; message: string } | null;
  onFile: (field: string, file: File | undefined, onSuccess: (img: ImageValue) => void) => void;
}) {
  return (
    <div className="flex-1 min-w-0">
      <div className="flex gap-2 items-center">
        <div className="flex rounded-md border border-slate-600 overflow-hidden shrink-0">
          <button
            type="button"
            onClick={() => onChange({ ...option, kind: 'text' })}
            className={`px-2 py-1 text-xs ${option.kind === 'text' ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-400'}`}
          >
            Text
          </button>
          <button
            type="button"
            onClick={() => onChange({ ...option, kind: 'image' })}
            className={`px-2 py-1 text-xs ${option.kind === 'image' ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-400'}`}
          >
            Image
          </button>
        </div>
        {option.kind === 'text' ? (
          <Input
            placeholder="Option text"
            value={option.text}
            onChange={(e) => onChange({ ...option, text: e.target.value })}
            className="flex-1 text-sm"
          />
        ) : (
          <div className="flex-1 flex items-center gap-2 min-w-0">
            {option.image && (
              <img
                src={toDataUri(option.image) ?? undefined}
                alt=""
                className="h-8 w-8 rounded border border-slate-600 object-cover shrink-0"
              />
            )}
            <input
              type="file"
              accept={ALLOWED_IMAGE_TYPES.join(',')}
              onChange={(e) => onFile(fieldKey, e.target.files?.[0], (img) => onChange({ ...option, image: img }))}
              className="text-xs text-slate-400 min-w-0"
            />
          </div>
        )}
      </div>
      {imageError?.field === fieldKey && (
        <p className="text-red-400 text-xs mt-1">{imageError.message}</p>
      )}
    </div>
  );
}

function QuestionForm({
  initial,
  onSave,
  onCancel,
  saving,
}: {
  initial: FormState;
  onSave: (payload: ReturnType<typeof formToPayload>) => void;
  onCancel: () => void;
  saving: boolean;
}) {
  const [form, setForm] = useState<FormState>(initial);
  const [imageError, setImageError] = useState<{ field: string; message: string } | null>(null);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleImageFile(field: string, file: File | undefined, onSuccess: (img: ImageValue) => void) {
    if (!file) return;
    try {
      const image = await pickImageFile(file);
      setImageError(null);
      onSuccess(image);
    } catch (err) {
      setImageError({ field, message: err instanceof Error ? err.message : 'Could not read file' });
    }
  }

  return (
    <div className="space-y-4">
      {/* Type + grading */}
      <div className="flex gap-3">
        <div className="flex-1">
          <label className="block text-xs text-slate-400 mb-1">Question type</label>
          <select
            className="w-full rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-slate-100 text-sm"
            value={form.type}
            onChange={(e) => set('type', e.target.value as QuestionType)}
          >
            <option value="multiple_choice">Multiple Choice</option>
            <option value="true_false">True / False</option>
            <option value="fill_in_the_blank">Fill in the Blank</option>
            <option value="multi_select">Multi-Select (Select All That Apply)</option>
            <option value="click_region">Click the Region</option>
            <option value="numeric_estimate">Numeric Estimate</option>
          </select>
        </div>
        <div className="flex-1">
          <label className="block text-xs text-slate-400 mb-1">Grading</label>
          <select
            className="w-full rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-slate-100 text-sm"
            value={form.grading}
            onChange={(e) => set('grading', e.target.value as GradingType)}
          >
            <option value="ACCURACY">Accuracy</option>
            <option value="COMPLETENESS">Completeness</option>
          </select>
        </div>
      </div>

      {/* Prompt */}
      <div>
        <label className="block text-xs text-slate-400 mb-1">Prompt</label>
        <textarea
          className="w-full rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none text-sm"
          rows={3}
          placeholder="Question text\u2026"
          value={form.prompt}
          onChange={(e) => set('prompt', e.target.value)}
          required
        />
        <div className="mt-2 flex items-center gap-3">
          {form.promptImage && (
            <img
              src={toDataUri(form.promptImage) ?? undefined}
              alt=""
              className="h-12 w-12 rounded border border-slate-600 object-cover"
            />
          )}
          <input
            type="file"
            accept={ALLOWED_IMAGE_TYPES.join(',')}
            onChange={(e) => void handleImageFile('prompt', e.target.files?.[0], (img) => set('promptImage', img))}
            className="text-xs text-slate-400"
          />
          {form.promptImage && (
            <Button type="button" variant="ghost" size="sm" onClick={() => set('promptImage', null)}>
              Remove
            </Button>
          )}
        </div>
        {imageError?.field === 'prompt' && (
          <p className="text-red-400 text-xs mt-1">{imageError.message}</p>
        )}
      </div>

      {/* Type-specific */}
      {form.type === 'multiple_choice' && (
        <div>
          <label className="block text-xs text-slate-400 mb-2">Options</label>
          {form.grading === 'ACCURACY' && (
            <div className="flex gap-2 mb-1 px-0.5">
              <span className="flex-1 text-xs text-slate-500">Answer text</span>
              <span className="w-24 text-xs text-slate-500">Points</span>
              {form.mcOptions.length > 2 && <span className="w-7" />}
            </div>
          )}
          <div className="space-y-2">
            {form.mcOptions.map((opt, i) => (
              <div key={i} className="flex gap-2 items-center">
                <OptionContentEditor
                  option={opt}
                  fieldKey={`mc-${i}`}
                  imageError={imageError}
                  onFile={handleImageFile}
                  onChange={(next) => {
                    const opts = [...form.mcOptions];
                    opts[i] = next;
                    set('mcOptions', opts);
                  }}
                />
                {form.grading === 'ACCURACY' && (
                  <Input
                    type="number"
                    placeholder="pts"
                    value={opt.points}
                    onChange={(e) => {
                      const opts = [...form.mcOptions];
                      opts[i] = { ...opts[i], points: Number(e.target.value) };
                      set('mcOptions', opts);
                    }}
                    className="w-24 text-sm"
                    min="0"
                    step="any"
                  />
                )}
                {form.mcOptions.length > 2 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => set('mcOptions', form.mcOptions.filter((_, j) => j !== i))}
                  >
                    <Trash2 size={12} />
                  </Button>
                )}
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => set('mcOptions', [...form.mcOptions, emptyTextOption(0)])}
            >
              <Plus size={12} className="mr-1" /> Add option
            </Button>
          </div>
        </div>
      )}

      {form.type === 'multi_select' && (
        <div>
          <label className="block text-xs text-slate-400 mb-2">Options</label>
          {form.grading === 'ACCURACY' && (
            <div className="flex gap-2 mb-1 px-0.5">
              <span className="flex-1 text-xs text-slate-500">Answer text</span>
              <span className="w-24 text-xs text-slate-500">Points (neg = penalty)</span>
              {form.msOptions.length > 2 && <span className="w-7" />}
            </div>
          )}
          <div className="space-y-2">
            {form.msOptions.map((opt, i) => (
              <div key={i} className="flex gap-2 items-center">
                <OptionContentEditor
                  option={opt}
                  fieldKey={`ms-${i}`}
                  imageError={imageError}
                  onFile={handleImageFile}
                  onChange={(next) => {
                    const opts = [...form.msOptions];
                    opts[i] = next;
                    set('msOptions', opts);
                  }}
                />
                {form.grading === 'ACCURACY' && (
                  <Input
                    type="number"
                    placeholder="pts"
                    value={opt.points}
                    onChange={(e) => {
                      const opts = [...form.msOptions];
                      opts[i] = { ...opts[i], points: Number(e.target.value) };
                      set('msOptions', opts);
                    }}
                    className="w-24 text-sm"
                    step="any"
                  />
                )}
                {form.msOptions.length > 2 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => set('msOptions', form.msOptions.filter((_, j) => j !== i))}
                  >
                    <Trash2 size={12} />
                  </Button>
                )}
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => set('msOptions', [...form.msOptions, emptyTextOption(1)])}
            >
              <Plus size={12} className="mr-1" /> Add option
            </Button>
          </div>
          {form.grading === 'ACCURACY' && (
            <p className="text-slate-500 text-xs mt-1">
              Correct options: positive pts. Distractors: negative pts (penalty). Score = sum of selected, capped at 0.
            </p>
          )}
        </div>
      )}

      {form.type === 'true_false' && form.grading === 'ACCURACY' && (
        <div>
          <label className="block text-xs text-slate-400 mb-2">Points per answer</label>
          <div className="flex gap-4">
            <div>
              <span className="text-slate-300 text-sm">True:</span>
              <Input
                type="number"
                value={form.tfTruePoints}
                onChange={(e) => set('tfTruePoints', Number(e.target.value))}
                className="w-28 mt-1 text-sm"
                min="0"
                step="any"
              />
            </div>
            <div>
              <span className="text-slate-300 text-sm">False:</span>
              <Input
                type="number"
                value={form.tfFalsePoints}
                onChange={(e) => set('tfFalsePoints', Number(e.target.value))}
                className="w-28 mt-1 text-sm"
                min="0"
                step="any"
              />
            </div>
          </div>
        </div>
      )}

      {form.type === 'fill_in_the_blank' && form.grading === 'ACCURACY' && (
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-slate-400 mb-2">Accepted answers</label>
            <div className="flex gap-2 mb-1 px-0.5">
              <span className="flex-1 text-xs text-slate-500">Answer text</span>
              <span className="w-24 text-xs text-slate-500">Points</span>
              {form.fibAnswers.length > 1 && <span className="w-7" />}
            </div>
            <div className="space-y-2">
              {form.fibAnswers.map((ans, i) => (
                <div key={i} className="flex gap-2 items-center">
                  <Input
                    placeholder={`Answer ${i + 1}`}
                    value={ans.text}
                    onChange={(e) => {
                      const answers = [...form.fibAnswers];
                      answers[i] = { ...answers[i], text: e.target.value };
                      set('fibAnswers', answers);
                    }}
                    className="flex-1 text-sm"
                  />
                  <Input
                    type="number"
                    placeholder="pts"
                    value={ans.points}
                    onChange={(e) => {
                      const answers = [...form.fibAnswers];
                      answers[i] = { ...answers[i], points: Number(e.target.value) };
                      set('fibAnswers', answers);
                    }}
                    className="w-24 text-sm"
                    min="0"
                    step="any"
                  />
                  {form.fibAnswers.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => set('fibAnswers', form.fibAnswers.filter((_, j) => j !== i))}
                    >
                      <Trash2 size={12} />
                    </Button>
                  )}
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => set('fibAnswers', [...form.fibAnswers, { text: '', points: 1 }])}
              >
                <Plus size={12} className="mr-1" /> Add answer
              </Button>
            </div>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Edit distance tolerance (fuzzy match)</label>
            <Input
              type="number"
              value={form.fibEditDistance}
              onChange={(e) => set('fibEditDistance', Number(e.target.value))}
              className="w-28 text-sm"
              min="0"
            />
          </div>
        </div>
      )}

      {form.type === 'click_region' && (
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Image</label>
            <div className="flex items-center gap-3">
              {form.clickImage && (
                <img
                  src={toDataUri(form.clickImage) ?? undefined}
                  alt=""
                  className="h-12 w-12 rounded border border-slate-600 object-cover"
                />
              )}
              <input
                type="file"
                accept={ALLOWED_IMAGE_TYPES.join(',')}
                onChange={(e) => void handleImageFile('click', e.target.files?.[0], (img) => set('clickImage', img))}
                className="text-xs text-slate-400"
              />
            </div>
            {imageError?.field === 'click' && (
              <p className="text-red-400 text-xs mt-1">{imageError.message}</p>
            )}
          </div>
          {form.grading === 'ACCURACY' && (
            <>
              <div>
                <label className="block text-xs text-slate-400 mb-2">
                  Click the image to place the target
                </label>
                <ClickRegionPicker
                  image={form.clickImage}
                  x={form.clickTargetX}
                  y={form.clickTargetY}
                  onPick={(x, y) => {
                    set('clickTargetX', x);
                    set('clickTargetY', y);
                  }}
                />
              </div>
              <div className="flex gap-4">
                <div>
                  <span className="text-slate-300 text-sm">Full-credit radius:</span>
                  <Input
                    type="number"
                    value={form.clickFullRadius}
                    onChange={(e) => set('clickFullRadius', Number(e.target.value))}
                    className="w-28 mt-1 text-sm"
                    min="0"
                    step="any"
                  />
                </div>
                <div>
                  <span className="text-slate-300 text-sm">Partial-credit radius:</span>
                  <Input
                    type="number"
                    value={form.clickPartialRadius}
                    onChange={(e) => set('clickPartialRadius', Number(e.target.value))}
                    className="w-28 mt-1 text-sm"
                    min="0"
                    step="any"
                  />
                </div>
                <div>
                  <span className="text-slate-300 text-sm">Partial credit ratio:</span>
                  <Input
                    type="number"
                    value={form.clickPartialRatio}
                    onChange={(e) => set('clickPartialRatio', Number(e.target.value))}
                    className="w-28 mt-1 text-sm"
                    min="0"
                    max="1"
                    step="any"
                  />
                </div>
              </div>
              <p className="text-slate-500 text-xs">
                Radii are fractions of the image's width/height (0–1), not pixels.
              </p>
            </>
          )}
        </div>
      )}

      {form.type === 'numeric_estimate' && (
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Unit (optional)</label>
            <Input
              placeholder="e.g. years, km, °F"
              value={form.numericUnit}
              onChange={(e) => set('numericUnit', e.target.value)}
              className="w-48 text-sm"
            />
          </div>
          {form.grading === 'ACCURACY' && (
            <div className="flex gap-4 flex-wrap">
              <div>
                <span className="text-slate-300 text-sm">Correct value:</span>
                <Input
                  type="number"
                  value={form.numericCorrectValue}
                  onChange={(e) => set('numericCorrectValue', Number(e.target.value))}
                  className="w-28 mt-1 text-sm"
                  step="any"
                />
              </div>
              <div>
                <span className="text-slate-300 text-sm">Full-credit tolerance (±):</span>
                <Input
                  type="number"
                  value={form.numericFullTolerance}
                  onChange={(e) => set('numericFullTolerance', Number(e.target.value))}
                  className="w-28 mt-1 text-sm"
                  min="0"
                  step="any"
                />
              </div>
              <div>
                <span className="text-slate-300 text-sm">Partial-credit tolerance (±):</span>
                <Input
                  type="number"
                  value={form.numericPartialTolerance}
                  onChange={(e) => set('numericPartialTolerance', Number(e.target.value))}
                  className="w-28 mt-1 text-sm"
                  min="0"
                  step="any"
                />
              </div>
              <div>
                <span className="text-slate-300 text-sm">Partial credit ratio:</span>
                <Input
                  type="number"
                  value={form.numericPartialRatio}
                  onChange={(e) => set('numericPartialRatio', Number(e.target.value))}
                  className="w-28 mt-1 text-sm"
                  min="0"
                  max="1"
                  step="any"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Time + points */}
      <div className="flex gap-4">
        <div>
          <label className="block text-xs text-slate-400 mb-1">Time limit (seconds)</label>
          <Input
            type="number"
            value={form.timeLimitSeconds}
            onChange={(e) => set('timeLimitSeconds', Number(e.target.value))}
            className="w-28 text-sm"
            min="2"
            max="300"
          />
        </div>
        {(form.grading === 'COMPLETENESS' ||
          form.type === 'click_region' ||
          form.type === 'numeric_estimate') && (
          <div>
            <label className="block text-xs text-slate-400 mb-1">Points value</label>
            <Input
              type="number"
              value={form.pointsValue}
              onChange={(e) => set('pointsValue', Number(e.target.value))}
              className="w-28 text-sm"
              min="0"
              max="100000"
              step="any"
            />
          </div>
        )}
      </div>

      <div className="flex gap-3">
        <Button type="button" onClick={() => onSave(formToPayload(form))} disabled={saving}>
          {saving ? 'Saving\u2026' : 'Save Question'}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

// ---- Main page ----

export default function QuestionEditorPage() {
  const { gameId } = useParams<{ gameId: string }>();
  const navigate = useNavigate();
  const [game, setGame] = useState<Game | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);

  async function load() {
    try {
      const [g, qs] = await Promise.all([
        api.get<Game>(`/admin/games/${gameId}`),
        api.get<Question[]>(`/admin/games/${gameId}/questions`),
      ]);
      setGame(g);
      setQuestions(qs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, [gameId]);

  async function addQuestion(payload: ReturnType<typeof formToPayload>) {
    setSaving(true);
    setError('');
    try {
      await api.post(`/admin/games/${gameId}/questions`, payload);
      setShowAddForm(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save question');
    } finally {
      setSaving(false);
    }
  }

  async function updateQuestion(id: number, payload: ReturnType<typeof formToPayload>) {
    setSaving(true);
    setError('');
    try {
      await api.put(`/admin/games/${gameId}/questions/${id}`, payload);
      setEditingId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update question');
    } finally {
      setSaving(false);
    }
  }

  async function deleteQuestion(id: number) {
    if (!confirm('Delete this question?')) return;
    try {
      await api.delete(`/admin/games/${gameId}/questions/${id}`);
      setQuestions((prev) => prev.filter((q) => q.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete question');
    }
  }

  async function moveQuestion(index: number, direction: -1 | 1) {
    const newOrder = [...questions];
    const target = index + direction;
    if (target < 0 || target >= newOrder.length) return;
    [newOrder[index], newOrder[target]] = [newOrder[target], newOrder[index]];
    try {
      await api.post(`/admin/games/${gameId}/questions/reorder`, {
        order: newOrder.map((q) => q.id),
      });
      setQuestions(newOrder);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reorder');
    }
  }

  async function handleExport() {
    setDownloading(true);
    setError('');
    try {
      await api.download(`/admin/games/${gameId}/export`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setDownloading(false);
    }
  }

  const typeLabel: Record<QuestionType, string> = {
    multiple_choice: 'MC',
    true_false: 'T/F',
    fill_in_the_blank: 'Fill',
    multi_select: 'Multi',
    click_region: 'Click',
    numeric_estimate: 'Numeric',
  };

  if (loading) return <div className="p-8 text-slate-400">Loading\u2026</div>;

  return (
    <div className="p-8 max-w-4xl space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <button
            onClick={() => navigate('/games')}
            className="flex items-center gap-2 text-slate-400 hover:text-slate-100 text-sm mb-2"
          >
            <ArrowLeft size={14} /> Back to Games
          </button>
          <h2 className="text-2xl font-bold text-slate-100">{game?.title}</h2>
          <p className="text-slate-400 text-sm mt-0.5">{questions.length} question{questions.length !== 1 ? 's' : ''}</p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleExport()}
            disabled={downloading}
          >
            <Download size={14} className="mr-1" />
            {downloading ? 'Exporting\u2026' : 'Export JSON'}
          </Button>
          <Button size="sm" onClick={() => { setShowAddForm(true); setEditingId(null); }}>
            <Plus size={14} className="mr-1" /> Add Question
          </Button>
        </div>
      </div>

      {error && <p className="text-red-400 text-sm">{error}</p>}

      {/* Add question form */}
      {showAddForm && (
        <Card>
          <CardHeader><h3 className="font-semibold text-slate-100">New Question</h3></CardHeader>
          <CardContent>
            <QuestionForm
              initial={defaultForm()}
              onSave={(payload) => void addQuestion(payload)}
              onCancel={() => setShowAddForm(false)}
              saving={saving}
            />
          </CardContent>
        </Card>
      )}

      {/* Question list */}
      {questions.length === 0 && !showAddForm && (
        <p className="text-slate-400">No questions yet. Add one above.</p>
      )}

      <div className="space-y-4">
        {questions.map((q, i) => (
          <Card key={q.id}>
            {editingId === q.id ? (
              <>
                <CardHeader>
                  <h3 className="font-semibold text-slate-100">Edit Question {i + 1}</h3>
                </CardHeader>
                <CardContent>
                  <QuestionForm
                    initial={questionToForm(q)}
                    onSave={(payload) => void updateQuestion(q.id, payload)}
                    onCancel={() => setEditingId(null)}
                    saving={saving}
                  />
                </CardContent>
              </>
            ) : (
              <div className="flex items-start gap-4 px-6 py-4">
                {/* Reorder buttons */}
                <div className="flex flex-col gap-1 mt-1">
                  <button
                    onClick={() => void moveQuestion(i, -1)}
                    disabled={i === 0}
                    className="text-slate-500 hover:text-slate-200 disabled:opacity-20"
                  >
                    <ChevronUp size={16} />
                  </button>
                  <button
                    onClick={() => void moveQuestion(i, 1)}
                    disabled={i === questions.length - 1}
                    className="text-slate-500 hover:text-slate-200 disabled:opacity-20"
                  >
                    <ChevronDown size={16} />
                  </button>
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-slate-500 text-xs font-mono">Q{i + 1}</span>
                    <span className="px-1.5 py-0.5 rounded text-xs bg-slate-700 text-slate-300">
                      {typeLabel[q.type]}
                    </span>
                    <span className="px-1.5 py-0.5 rounded text-xs bg-slate-700 text-slate-300">
                      {q.grading_type}
                    </span>
                    <span className="text-slate-500 text-xs">{q.time_limit_seconds}s \u00b7 {q.points_value}pts</span>
                  </div>
                  <p className="text-slate-100 text-sm leading-relaxed">{q.prompt}</p>
                  {q.prompt_image && (
                    <img
                      src={toDataUri(q.prompt_image) ?? undefined}
                      alt=""
                      className="mt-1 h-10 w-10 rounded border border-slate-600 object-cover"
                    />
                  )}

                  {q.type === 'multiple_choice' && (
                    <div className="mt-2 space-y-1">
                      {((q.config['options'] as unknown[]) ?? []).map((opt, oi) => {
                        const pts = ((q.answer_data['answer_points'] as number[]) ?? [])[oi] ?? 0;
                        return (
                          <div key={oi} className="flex items-center gap-2 text-xs">
                            <span className={pts > 0 ? 'text-green-400' : 'text-slate-500'}>
                              {pts > 0 ? '\u2713' : '\u25cb'}
                            </span>
                            <span className={pts > 0 ? 'text-slate-200' : 'text-slate-400'}><OptionPreview item={opt} /></span>
                            {pts > 0 && <span className="text-slate-500">({pts}pts)</span>}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {q.type === 'true_false' && (
                    <div className="mt-2 flex gap-4 text-xs">
                      {(['true', 'false'] as const).map((k) => {
                        const pts = (q.answer_data['answer_points'] as Record<string, number>)?.[k] ?? 0;
                        return (
                          <span key={k} className={pts > 0 ? 'text-green-400' : 'text-slate-500'}>
                            {k.charAt(0).toUpperCase() + k.slice(1)}: {pts}pts
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {q.type === 'fill_in_the_blank' && (
                    <div className="mt-2 text-xs text-slate-400">
                      Accepted: {((q.answer_data['acceptedAnswers'] as string[]) ?? []).join(', ')}
                      {(q.answer_data['editDistance'] as number) > 0 && (
                        <span className="ml-2 text-slate-500">(\u00b1{q.answer_data['editDistance'] as number} edit distance)</span>
                      )}
                    </div>
                  )}

                  {q.type === 'multi_select' && (
                    <div className="mt-2 space-y-1">
                      {((q.config['options'] as unknown[]) ?? []).map((opt, oi) => {
                        const pts = ((q.answer_data['answer_points'] as number[]) ?? [])[oi] ?? 0;
                        const isCorrect = pts > 0;
                        return (
                          <div key={oi} className="flex items-center gap-2 text-xs">
                            <span className={isCorrect ? 'text-green-400' : pts < 0 ? 'text-red-400' : 'text-slate-500'}>
                              {isCorrect ? '\u2713' : pts < 0 ? '\u2212' : '\u25cb'}
                            </span>
                            <span className={isCorrect ? 'text-slate-200' : 'text-slate-400'}><OptionPreview item={opt} /></span>
                            {pts !== 0 && <span className="text-slate-500">({pts > 0 ? '+' : ''}{pts}pts)</span>}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {q.type === 'click_region' && (() => {
                    const image = q.config['image'] as ImageValue | undefined;
                    const target = q.answer_data['target'] as { x: number; y: number } | undefined;
                    return (
                      <div className="mt-2">
                        {image ? (
                          <div className="relative inline-block w-32">
                            <img src={toDataUri(image) ?? undefined} className="w-32 rounded border border-slate-600" alt="" />
                            {target && (
                              <div
                                className="absolute w-2.5 h-2.5 -ml-[5px] -mt-[5px] rounded-full bg-red-500 border border-white pointer-events-none"
                                style={{ left: `${target.x * 100}%`, top: `${target.y * 100}%` }}
                              />
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-500">No image set</span>
                        )}
                      </div>
                    );
                  })()}

                  {q.type === 'numeric_estimate' && (
                    <div className="mt-2 text-xs text-slate-400">
                      Correct: {String(q.answer_data['correctValue'] ?? '—')}
                      {' '}(full ±{String(q.answer_data['fullCreditTolerance'] ?? 0)}, half ±
                      {String(q.answer_data['partialCreditTolerance'] ?? 0)})
                    </div>
                  )}
                </div>

                <div className="flex gap-1 shrink-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => { setEditingId(q.id); setShowAddForm(false); }}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void deleteQuestion(q.id)}
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              </div>
            )}
          </Card>
        ))}
      </div>
    </div>
  );
}
