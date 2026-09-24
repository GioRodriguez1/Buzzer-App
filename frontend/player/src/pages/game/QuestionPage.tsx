import { useRef, useState, useCallback, useEffect } from 'react';
import { useGame } from './GameLayout';
import { TimerBar } from '../../components/ui/TimerBar';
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
      return <span className="text-xs italic opacity-80">Image failed to load</span>;
    }
    return (
      <img
        src={`data:${opt.contentType};base64,${opt.data}`}
        onError={() => setFailed(true)}
        alt=""
        className="max-h-16 max-w-full rounded-md object-contain"
      />
    );
  }
  return <span>{opt.value}</span>;
}

const OPTION_COLORS = [
  'bg-red-600 hover:bg-red-500 border-red-500',
  'bg-blue-600 hover:bg-blue-500 border-blue-500',
  'bg-yellow-500 hover:bg-yellow-400 border-yellow-400',
  'bg-green-600 hover:bg-green-500 border-green-500',
  'bg-purple-600 hover:bg-purple-500 border-purple-500',
  'bg-orange-500 hover:bg-orange-400 border-orange-400',
  'bg-pink-600 hover:bg-pink-500 border-pink-500',
  'bg-teal-600 hover:bg-teal-500 border-teal-500',
];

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
      <div className="w-full max-w-md mx-auto rounded-xl border-2 border-red-800 bg-red-950/40 p-6 text-center">
        <p className="text-red-300 text-sm font-semibold">Couldn't load the question image.</p>
        <p className="text-red-400/80 text-xs mt-1">Let the host know — this question can't be answered right now.</p>
      </div>
    );
  }

  return (
    <div className="relative w-full max-w-md mx-auto">
      <canvas
        ref={canvasRef}
        onPointerUp={handlePointerUp}
        style={{ touchAction: 'none' }}
        className={`w-full rounded-xl border-2 border-slate-600 ${disabled || !loaded ? '' : 'cursor-crosshair'}`}
      />
      {!loaded && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-800/60 rounded-xl">
          <p className="text-slate-400 text-sm">Loading image…</p>
        </div>
      )}
      {loaded && tapPoint && (
        <div
          className="absolute w-5 h-5 -ml-2.5 -mt-2.5 rounded-full bg-red-500 border-2 border-white pointer-events-none"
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
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-slate-400">Loading question…</p>
      </div>
    );
  }

  function submit(answerData: Record<string, unknown>) {
    if (submitted) return;
    setSubmitted(true);
    emitAnswer(currentQuestion!.questionId, answerData, Date.now() - startTimeRef.current);
  }

  const questionLabel = (
    <p className="text-slate-400 text-sm text-center tracking-wide uppercase mb-1">
      Question {currentQuestion.questionNumber} of {currentQuestion.totalQuestions}
    </p>
  );

  // Was never rendered anywhere in this file before T8 — confirmed by reading it — so this is
  // new UI, not an addition to an existing block.
  const promptBlock = (
    <div className="text-center px-2 pb-1">
      <p className="text-slate-100 text-lg font-semibold leading-snug">{currentQuestion.prompt}</p>
      {currentQuestion.promptImage && (
        <img
          src={toDataUri(currentQuestion.promptImage)}
          alt=""
          className="mt-3 max-h-56 max-w-full mx-auto rounded-xl border border-slate-600 object-contain"
        />
      )}
    </div>
  );

  const lockedMsg = (
    <p className="text-center text-amber-400 text-sm mt-4 font-semibold">
      Answers locked — waiting for results…
    </p>
  );

  if (currentQuestion.type === 'multiple_choice') {
    const options = currentQuestion.config.options ?? [];
    return (
      <div className="py-6 px-4 flex flex-col gap-3">
        <div className="pb-2">
          {questionLabel}
          <TimerBar key={currentQuestion.questionId} totalSeconds={currentQuestion.timeLimitSeconds} paused={questionLocked} />
        </div>
        {promptBlock}
        {options.map((opt, i) => (
          <button
            key={i}
            disabled={submitted || questionLocked}
            onClick={() => submit({ selectedIndex: i })}
            className={`w-full flex items-center gap-4 rounded-2xl px-5 py-4 text-left text-white font-semibold text-lg border-2 transition-all
              ${submitted || questionLocked ? 'opacity-50 cursor-not-allowed' : 'active:scale-95'}
              ${OPTION_COLORS[i % OPTION_COLORS.length]}`}
          >
            <span className="text-2xl font-black w-8 shrink-0">{optionLabel(i)}</span>
            <OptionContent opt={opt} />
          </button>
        ))}
        {submitted && <p className="text-center text-slate-400 text-sm mt-4">Answer submitted — waiting for results…</p>}
        {!submitted && questionLocked && lockedMsg}
      </div>
    );
  }

  if (currentQuestion.type === 'true_false') {
    return (
      <div className="min-h-screen flex flex-col justify-center p-4 gap-4">
        {questionLabel}
        <TimerBar key={currentQuestion.questionId} totalSeconds={currentQuestion.timeLimitSeconds} paused={questionLocked} />
        {promptBlock}
        <button
          disabled={submitted || questionLocked}
          onClick={() => submit({ selectedValue: true })}
          className={`w-full rounded-2xl py-8 text-white font-black text-3xl border-2 border-green-500 transition-all
            ${submitted || questionLocked ? 'opacity-50 cursor-not-allowed bg-green-700' : 'bg-green-600 hover:bg-green-500 active:scale-95'}`}
        >
          True
        </button>
        <button
          disabled={submitted || questionLocked}
          onClick={() => submit({ selectedValue: false })}
          className={`w-full rounded-2xl py-8 text-white font-black text-3xl border-2 border-red-500 transition-all
            ${submitted || questionLocked ? 'opacity-50 cursor-not-allowed bg-red-700' : 'bg-red-600 hover:bg-red-500 active:scale-95'}`}
        >
          False
        </button>
        {submitted && <p className="text-center text-slate-400 text-sm mt-2">Answer submitted — waiting for results…</p>}
        {!submitted && questionLocked && lockedMsg}
      </div>
    );
  }

  if (currentQuestion.type === 'fill_in_the_blank') {
    const maxLength = currentQuestion.config.maxLength ?? 100;
    return (
      <div className="min-h-screen flex flex-col justify-center p-4 gap-5">
        {questionLabel}
        <TimerBar key={currentQuestion.questionId} totalSeconds={currentQuestion.timeLimitSeconds} paused={questionLocked} />
        {promptBlock}

        {submitted ? (
          <div className="flex flex-col items-center gap-3">
            <div className="text-5xl">🔒</div>
            <p className="text-slate-100 text-xl font-bold">Answer locked in!</p>
            <p className="text-slate-400 text-base italic">"{inputValue.trim()}"</p>
            <p className="text-slate-500 text-sm mt-2">Waiting for results…</p>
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
            <input
              type="text"
              maxLength={maxLength}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="Type your answer…"
              autoFocus
              className="w-full rounded-xl px-4 py-4 text-slate-900 text-xl bg-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="submit"
              disabled={!inputValue.trim()}
              className="w-full rounded-2xl py-5 text-white font-black text-2xl bg-indigo-600 hover:bg-indigo-500 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Submit
            </button>
          </form>
        )}
      </div>
    );
  }

  if (currentQuestion.type === 'multi_select') {
    const options = currentQuestion.config.options ?? [];
    return (
      <div className="py-6 px-4 flex flex-col gap-3">
        <div className="pb-2">
          {questionLabel}
          <TimerBar key={currentQuestion.questionId} totalSeconds={currentQuestion.timeLimitSeconds} paused={questionLocked} />
        </div>
        {promptBlock}
        <p className="text-center text-slate-400 text-sm">Select all that apply</p>
        {options.map((opt, i) => {
          const isSelected = selectedIndices.has(i);
          return (
            <button
              key={i}
              disabled={submitted || questionLocked}
              onClick={() => toggleIndex(i)}
              className={`w-full flex items-center gap-4 rounded-2xl px-5 py-4 text-left font-semibold text-lg border-2 transition-all
                ${submitted || questionLocked ? 'opacity-50 cursor-not-allowed' : 'active:scale-95'}
                ${isSelected
                  ? 'bg-indigo-600 border-indigo-400 text-white'
                  : 'bg-slate-700 border-slate-600 text-slate-200 hover:bg-slate-600'
                }`}
            >
              <span className={`text-xl font-black w-8 shrink-0 flex items-center justify-center rounded-md border-2 transition-colors
                ${isSelected ? 'border-white bg-white text-indigo-700' : 'border-slate-500 text-slate-400'}`}>
                {isSelected ? '✓' : optionLabel(i)}
              </span>
              <OptionContent opt={opt} />
            </button>
          );
        })}
        {!submitted && !questionLocked && (
          <button
            disabled={selectedIndices.size === 0}
            onClick={() => submit({ selectedIndices: Array.from(selectedIndices) })}
            className="w-full rounded-2xl py-5 text-white font-black text-2xl bg-indigo-600 hover:bg-indigo-500 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed mt-2"
          >
            Submit ({selectedIndices.size} selected)
          </button>
        )}
        {submitted && <p className="text-center text-slate-400 text-sm mt-4">Answer submitted — waiting for results…</p>}
        {!submitted && questionLocked && lockedMsg}
      </div>
    );
  }

  if (currentQuestion.type === 'numeric_estimate') {
    const unit = currentQuestion.config.unit;
    return (
      <div className="min-h-screen flex flex-col justify-center p-4 gap-5">
        {questionLabel}
        <TimerBar key={currentQuestion.questionId} totalSeconds={currentQuestion.timeLimitSeconds} paused={questionLocked} />
        {promptBlock}

        {submitted ? (
          <div className="flex flex-col items-center gap-3">
            <div className="text-5xl">🔒</div>
            <p className="text-slate-100 text-xl font-bold">Answer locked in!</p>
            <p className="text-slate-400 text-base italic">
              {inputValue}{unit ? ` ${unit}` : ''}
            </p>
            <p className="text-slate-500 text-sm mt-2">Waiting for results…</p>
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
              <input
                type="number"
                inputMode="decimal"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="Your estimate…"
                autoFocus
                className="w-full rounded-xl px-4 py-4 text-slate-900 text-xl bg-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {unit && <span className="text-slate-300 text-lg font-semibold shrink-0">{unit}</span>}
            </div>
            <button
              type="submit"
              disabled={!inputValue.trim() || Number.isNaN(Number(inputValue))}
              className="w-full rounded-2xl py-5 text-white font-black text-2xl bg-indigo-600 hover:bg-indigo-500 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Submit
            </button>
          </form>
        )}
      </div>
    );
  }

  if (currentQuestion.type === 'click_region') {
    const imageUrl = toDataUri(currentQuestion.config.image);
    return (
      <div className="min-h-screen flex flex-col justify-center p-4 gap-5">
        {questionLabel}
        <TimerBar key={currentQuestion.questionId} totalSeconds={currentQuestion.timeLimitSeconds} paused={questionLocked} />
        {promptBlock}

        {submitted ? (
          <div className="flex flex-col items-center gap-3">
            <div className="text-5xl">🔒</div>
            <p className="text-slate-100 text-xl font-bold">Answer locked in!</p>
            <p className="text-slate-500 text-sm mt-2">Waiting for results…</p>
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
            <p className="text-center text-slate-400 text-sm">
              {tapPoint ? 'Tap again to reposition' : 'Tap the image to place your guess'}
            </p>
            <button
              disabled={!tapPoint}
              onClick={() => tapPoint && submit({ x: tapPoint.x, y: tapPoint.y })}
              className="w-full rounded-2xl py-5 text-white font-black text-2xl bg-indigo-600 hover:bg-indigo-500 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Submit
            </button>
          </div>
        ) : (
          <p className="text-center text-slate-400 text-sm">No image configured for this question.</p>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <p className="text-slate-400">Unsupported question type.</p>
    </div>
  );
}
