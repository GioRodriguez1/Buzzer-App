import { useRef, useState, useCallback, useEffect } from 'react';
import { useGame } from './GameLayout';
import { TimerBar } from '../../components/ui/TimerBar';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { cn } from '../../lib/utils';
import type { ImageValue, OptionItem } from '../../types/game';

function toDataUri(image: ImageValue | null | undefined): string | undefined {
  return image ? `data:${image.contentType};base64,${image.data}` : undefined;
}

// Renders one option: its text, or its image (with its own load-failure state — unlike
// ClickRegionCapture, nothing here handled a broken image before). Also tolerates a plain
// string — a question saved before T8 shipped and never re-edited since.
function OptionContent({ opt }: { opt: OptionItem }) {
  const [failed, setFailed] = useState(false);
  if (typeof opt === 'string') return <span>{opt}</span>;
  if (opt.type === 'image') {
    if (failed) {
      return <span className="text-sm italic">Image failed to load</span>;
    }
    return (
      // Light plate behind the image so transparent PNGs read on any tile.
      <span className="rounded-sm bg-qr-plate/90 p-1 inline-flex">
        <img
          src={`data:${opt.contentType};base64,${opt.data}`}
          onError={() => setFailed(true)}
          alt=""
          className="max-h-16 max-w-full rounded-md object-contain"
        />
      </span>
    );
  }
  return <span>{opt.value}</span>;
}

// Answer tiles. Every class is spelled out in full so Tailwind generates all of them; index
// into these arrays only, never build a class name from pieces.
const TILE_BASE = 'rounded-2xl border-t-2 border-tile-edge/30 shadow-1 min-h-16 font-semibold text-lg';
const TILE_CLASSES = [
  'bg-tile-1 text-on-tile-1',
  'bg-tile-2 text-on-tile-2',
  'bg-tile-3 text-on-tile-3',
  'bg-tile-4 text-on-tile-4',
  'bg-tile-5 text-on-tile-5',
  'bg-tile-6 text-on-tile-6',
  'bg-tile-7 text-on-tile-7',
  'bg-tile-8 text-on-tile-8',
] as const;
const TILE_GLYPHS = ['▲', '◆', '●', '■'] as const;
const TILE_DISABLED = 'saturate-50 brightness-75 cursor-not-allowed';

function optionLabel(i: number): string {
  return String.fromCharCode(65 + i); // A, B, C, … Z
}

// A canvas whose own pixel buffer is sized to the loaded image's aspect ratio, so the canvas's
// rendered CSS box is always exactly the rendered image's bounds. That sidesteps the letterboxing
// problem entirely (e.g. object-fit: contain leaving empty bars when the box's aspect ratio
// doesn't match the image's) — there's no separate "canvas bounds" vs. "rendered image bounds"
// to reconcile when a tap comes in, because by construction they're the same box.
function ClickRegionCapture({
  imageUrl,
  tapPoint,
  disabled,
  onTap,
}: {
  imageUrl: string;
  tapPoint: { x: number; y: number } | null;
  disabled: boolean;
  onTap: (x: number, y: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
    const img = new Image();
    img.onload = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const REFERENCE_WIDTH = 800;
      canvas.width = REFERENCE_WIDTH;
      canvas.height = Math.round(REFERENCE_WIDTH * (img.naturalHeight / img.naturalWidth));
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
      setLoaded(true);
    };
    img.onerror = () => setFailed(true);
    img.src = imageUrl;
  }, [imageUrl]);

  function handlePointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    if (disabled || !loaded) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    onTap(x, y);
  }

  if (failed) {
    return (
      <div className="w-full max-w-md mx-auto rounded-xl border border-danger-solid bg-danger-subtle text-danger-fg p-6 text-center">
        <p className="text-body font-semibold">Couldn't load the question image.</p>
        <p className="text-body-sm mt-1">Let the host know — this question can't be answered right now.</p>
      </div>
    );
  }

  return (
    <div className="relative w-full max-w-md mx-auto">
      <canvas
        ref={canvasRef}
        onPointerUp={handlePointerUp}
        style={{ touchAction: 'none' }}
        className={cn('w-full rounded-lg border-2 border-border-strong', !(disabled || !loaded) && 'cursor-crosshair')}
      />
      {!loaded && (
        <div className="absolute inset-0 flex items-center justify-center bg-canvas/60 text-fg-muted rounded-lg">
          <p className="text-sm">Loading image…</p>
        </div>
      )}
      {loaded && tapPoint && (
        <div
          className="absolute w-5 h-5 -ml-2.5 -mt-2.5 rounded-full bg-danger-solid ring-2 ring-on-danger pointer-events-none"
          style={{ left: `${tapPoint.x * 100}%`, top: `${tapPoint.y * 100}%` }}
        />
      )}
    </div>
  );
}

export default function QuestionPage() {
  const { currentQuestion, questionLocked, emitAnswer } = useGame();
  const startTimeRef = useRef(Date.now());
  const [submitted, setSubmitted] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [tapPoint, setTapPoint] = useState<{ x: number; y: number } | null>(null);

  const toggleIndex = useCallback((i: number) => {
    if (submitted || questionLocked) return;
    setSelectedIndices(prev => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i); else next.add(i);
      return next;
    });
  }, [submitted, questionLocked]);

  if (!currentQuestion) {
    return (
      <div className="min-h-screen flex items-center justify-center pt-16">
        <p className="text-fg-muted">Loading question…</p>
      </div>
    );
  }

  function submit(answerData: Record<string, unknown>) {
    if (submitted) return;
    setSubmitted(true);
    emitAnswer(currentQuestion!.questionId, answerData, Date.now() - startTimeRef.current);
  }

  const isDisabled = submitted || questionLocked;
  const disabledClasses = isDisabled ? TILE_DISABLED : '';

  const questionLabel = (
    <p className="text-eyebrow text-fg-muted text-center uppercase mb-1">
      Question {currentQuestion.questionNumber} of {currentQuestion.totalQuestions}
    </p>
  );

  // Was never rendered anywhere in this file before T8 — confirmed by reading it — so this is
  // new UI, not an addition to an existing block.
  const promptBlock = (
    <div className="text-center px-2 pb-1">
      <p className="text-title text-fg">{currentQuestion.prompt}</p>
      {currentQuestion.promptImage && (
        <img
          src={toDataUri(currentQuestion.promptImage)}
          alt=""
          className="mt-3 max-h-56 max-w-full mx-auto rounded-lg border border-border object-contain"
        />
      )}
    </div>
  );

  const lockedMsg = (
    <p className="text-center text-warning-fg text-sm mt-4 font-semibold">
      Answers locked — waiting for results…
    </p>
  );

  if (currentQuestion.type === 'multiple_choice') {
    const options = currentQuestion.config.options ?? [];
    return (
      <div className="mx-auto w-full max-w-md px-4 pt-16 pb-6 flex flex-col gap-3">
        <div className="pb-2">
          {questionLabel}
          <TimerBar key={currentQuestion.questionId} totalSeconds={currentQuestion.timeLimitSeconds} paused={questionLocked} />
        </div>
        {promptBlock}
        {options.map((opt, i) => (
          <button
            key={i}
            disabled={isDisabled}
            aria-disabled={isDisabled || undefined}
            onClick={() => submit({ selectedIndex: i })}
            className={cn(
              TILE_BASE,
              'w-full flex items-center gap-4 px-5 py-4 text-left transition-transform',
              TILE_CLASSES[i % 8],
              disabledClasses,
              !isDisabled && 'motion-safe:active:scale-95'
            )}
          >
            <span className="flex items-center gap-2 shrink-0">
              <span className="text-xl" aria-hidden="true">{TILE_GLYPHS[i % 4]}</span>
              <span className="text-2xl font-black w-8">{optionLabel(i)}</span>
            </span>
            <OptionContent opt={opt} />
          </button>
        ))}
        {submitted && <p className="text-center text-fg-muted text-sm mt-4">Answer submitted — waiting for results…</p>}
        {!submitted && questionLocked && lockedMsg}
      </div>
    );
  }

  if (currentQuestion.type === 'true_false') {
    return (
      <div className="min-h-screen mx-auto w-full max-w-md flex flex-col justify-center px-4 pt-16 pb-4 gap-4">
        {questionLabel}
        <TimerBar key={currentQuestion.questionId} totalSeconds={currentQuestion.timeLimitSeconds} paused={questionLocked} />
        {promptBlock}
        <button
          disabled={isDisabled}
          aria-disabled={isDisabled || undefined}
          onClick={() => submit({ selectedValue: true })}
          className={cn(
            TILE_BASE,
            'bg-tile-4 text-on-tile-4 min-h-24 text-heading-2',
            disabledClasses,
            'w-full flex items-center justify-center gap-3 transition-transform',
            !isDisabled && 'motion-safe:active:scale-95'
          )}
        >
          <span aria-hidden="true">✓</span> True
        </button>
        <button
          disabled={isDisabled}
          aria-disabled={isDisabled || undefined}
          onClick={() => submit({ selectedValue: false })}
          className={cn(
            TILE_BASE,
            'bg-tile-1 text-on-tile-1 min-h-24 text-heading-2',
            disabledClasses,
            'w-full flex items-center justify-center gap-3 transition-transform',
            !isDisabled && 'motion-safe:active:scale-95'
          )}
        >
          <span aria-hidden="true">✗</span> False
        </button>
        {submitted && <p className="text-center text-fg-muted text-sm mt-2">Answer submitted — waiting for results…</p>}
        {!submitted && questionLocked && lockedMsg}
      </div>
    );
  }

  if (currentQuestion.type === 'fill_in_the_blank') {
    const maxLength = currentQuestion.config.maxLength ?? 100;
    return (
      <div className="min-h-screen mx-auto w-full max-w-md flex flex-col justify-center px-4 pt-16 pb-4 gap-5">
        {questionLabel}
        <TimerBar key={currentQuestion.questionId} totalSeconds={currentQuestion.timeLimitSeconds} paused={questionLocked} />
        {promptBlock}

        {submitted ? (
          <div className="flex flex-col items-center gap-3">
            <div className="text-5xl" aria-hidden="true">🔒</div>
            <p className="text-fg text-xl font-bold">Answer locked in!</p>
            <p className="text-fg-muted text-base italic">"{inputValue.trim()}"</p>
            <p className="text-fg-muted text-sm mt-2">Waiting for results…</p>
          </div>
        ) : questionLocked ? (
          <div className="flex flex-col items-center gap-3 mt-4">
            {lockedMsg}
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = inputValue.trim();
              if (trimmed) submit({ text: trimmed });
            }}
            className="flex flex-col gap-4"
          >
            <Input
              type="text"
              maxLength={maxLength}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="Type your answer…"
              autoFocus
            />
            <Button
              type="submit"
              disabled={!inputValue.trim()}
              className="w-full h-14 text-heading-3"
            >
              Submit
            </Button>
          </form>
        )}
      </div>
    );
  }

  if (currentQuestion.type === 'multi_select') {
    const options = currentQuestion.config.options ?? [];
    return (
      <div className="mx-auto w-full max-w-md px-4 pt-16 pb-6 flex flex-col gap-3">
        <div className="pb-2">
          {questionLabel}
          <TimerBar key={currentQuestion.questionId} totalSeconds={currentQuestion.timeLimitSeconds} paused={questionLocked} />
        </div>
        {promptBlock}
        <p className="text-center text-fg-muted text-sm">Select all that apply</p>
        {options.map((opt, i) => {
          const isSelected = selectedIndices.has(i);
          return (
            <button
              key={i}
              disabled={isDisabled}
              aria-disabled={isDisabled || undefined}
              aria-pressed={isSelected}
              onClick={() => toggleIndex(i)}
              className={cn(
                'w-full min-h-16 flex items-center gap-4 rounded-2xl px-5 py-4 text-left font-semibold text-lg transition-transform',
                isSelected ? 'bg-primary text-on-primary' : 'bg-surface border border-border-strong text-fg',
                disabledClasses,
                !isDisabled && 'motion-safe:active:scale-95'
              )}
            >
              <span className={cn(
                'text-xl font-black w-8 shrink-0 flex items-center justify-center rounded-md border-2 transition-colors',
                isSelected ? 'border-on-primary bg-on-primary text-primary' : 'border-border-strong text-fg-muted'
              )}>
                {isSelected ? '✓' : optionLabel(i)}
              </span>
              <OptionContent opt={opt} />
            </button>
          );
        })}
        {!submitted && !questionLocked && (
          <Button
            disabled={selectedIndices.size === 0}
            onClick={() => submit({ selectedIndices: Array.from(selectedIndices) })}
            className="w-full h-14 text-heading-3 mt-2"
          >
            Submit ({selectedIndices.size} selected)
          </Button>
        )}
        {submitted && <p className="text-center text-fg-muted text-sm mt-4">Answer submitted — waiting for results…</p>}
        {!submitted && questionLocked && lockedMsg}
      </div>
    );
  }

  if (currentQuestion.type === 'numeric_estimate') {
    const unit = currentQuestion.config.unit;
    return (
      <div className="min-h-screen mx-auto w-full max-w-md flex flex-col justify-center px-4 pt-16 pb-4 gap-5">
        {questionLabel}
        <TimerBar key={currentQuestion.questionId} totalSeconds={currentQuestion.timeLimitSeconds} paused={questionLocked} />
        {promptBlock}

        {submitted ? (
          <div className="flex flex-col items-center gap-3">
            <div className="text-5xl" aria-hidden="true">🔒</div>
            <p className="text-fg text-xl font-bold">Answer locked in!</p>
            <p className="text-fg-muted text-base italic">
              {inputValue}{unit ? ` ${unit}` : ''}
            </p>
            <p className="text-fg-muted text-sm mt-2">Waiting for results…</p>
          </div>
        ) : questionLocked ? (
          <div className="flex flex-col items-center gap-3 mt-4">
            {lockedMsg}
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const value = Number(inputValue);
              if (inputValue.trim() && !Number.isNaN(value)) submit({ value });
            }}
            className="flex flex-col gap-4"
          >
            <div className="flex items-center gap-2">
              <Input
                type="number"
                inputMode="decimal"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="Your estimate…"
                autoFocus
              />
              {unit && <span className="text-title text-fg-secondary shrink-0">{unit}</span>}
            </div>
            <Button
              type="submit"
              disabled={!inputValue.trim() || Number.isNaN(Number(inputValue))}
              className="w-full h-14 text-heading-3"
            >
              Submit
            </Button>
          </form>
        )}
      </div>
    );
  }

  if (currentQuestion.type === 'click_region') {
    const imageUrl = toDataUri(currentQuestion.config.image);
    return (
      <div className="min-h-screen mx-auto w-full max-w-md flex flex-col justify-center px-4 pt-16 pb-4 gap-5">
        {questionLabel}
        <TimerBar key={currentQuestion.questionId} totalSeconds={currentQuestion.timeLimitSeconds} paused={questionLocked} />
        {promptBlock}

        {submitted ? (
          <div className="flex flex-col items-center gap-3">
            <div className="text-5xl" aria-hidden="true">🔒</div>
            <p className="text-fg text-xl font-bold">Answer locked in!</p>
            <p className="text-fg-muted text-sm mt-2">Waiting for results…</p>
          </div>
        ) : questionLocked ? (
          <div className="flex flex-col items-center gap-3 mt-4">
            {lockedMsg}
          </div>
        ) : imageUrl ? (
          <div className="flex flex-col gap-4">
            <ClickRegionCapture
              imageUrl={imageUrl}
              tapPoint={tapPoint}
              disabled={submitted || questionLocked}
              onTap={(x, y) => setTapPoint({ x, y })}
            />
            <p className="text-center text-fg-muted text-sm">
              {tapPoint ? 'Tap again to reposition' : 'Tap the image to place your guess'}
            </p>
            <Button
              disabled={!tapPoint}
              onClick={() => tapPoint && submit({ x: tapPoint.x, y: tapPoint.y })}
              className="w-full h-14 text-heading-3"
            >
              Submit
            </Button>
          </div>
        ) : (
          <p className="text-center text-fg-muted text-sm">No image configured for this question.</p>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6 pt-16">
      <p className="text-fg-muted">Unsupported question type.</p>
    </div>
  );
}
