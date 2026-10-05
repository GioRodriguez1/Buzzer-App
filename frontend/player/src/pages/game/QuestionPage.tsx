import { useRef, useState, useCallback, useEffect } from 'react';
import { useGame } from './GameLayout';
import { TimerBar } from '../../components/ui/TimerBar';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { ANSWER_TILE_BASE, FALSE_TILE, TRUE_TILE, answerLetter, answerTileColor } from '../../components/ui/answerTiles';
import { cn } from '../../lib/utils';
import type { ImageValue, OptionItem } from '../../types/game';

function toDataUri(image: ImageValue | null | undefined): string | undefined {
  return image ? `data:${image.contentType};base64,${image.data}` : undefined;
}

// Answer tiles: coloured A/B/C/D… tiles, same mapping as the Host (components/ui/answerTiles.ts,
// T9 R6/R7). Every class is a complete literal string so Tailwind generates all of them.
const TILE_ENABLED = 'hover:brightness-110 motion-safe:active:scale-95';
const TILE_DISABLED = 'saturate-50 brightness-75 cursor-not-allowed';

// Player MC tiles show only the letter (T9 R11); the answer text is on the Host screen. This is
// the tile's accessible name, so screen-reader users still hear the answer.
function optionAccessibleText(opt: OptionItem): string {
  if (typeof opt === 'string') return opt;
  return opt.type === 'image' ? 'image option' : opt.value;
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
  const tileState = isDisabled ? TILE_DISABLED : TILE_ENABLED;

  const questionLabel = (
    <p className="text-eyebrow text-fg-muted text-center uppercase mb-1">
      Question {currentQuestion.questionNumber} of {currentQuestion.totalQuestions}
    </p>
  );

  // The question is shown on the Host screen, not here (T9 R15). It stays as a screen-reader-only
  // heading so screen-reader users still hear what is being asked.
  const promptBlock = <h1 className="sr-only">{currentQuestion.prompt}</h1>;

  const lockedMsg = (
    <p className="text-center text-warning-fg text-sm mt-4 font-semibold">
      Answers locked — waiting for results…
    </p>
  );

  if (currentQuestion.type === 'multiple_choice') {
    const options = currentQuestion.config.options ?? [];
    return (
      // Full-viewport layout (T9 R11): the answer grid takes all height left under the prompt.
      <div className="mx-auto w-full max-w-2xl min-h-dvh px-4 pt-16 pb-4 flex flex-col gap-3">
        <div className="pb-2">
          {questionLabel}
          <TimerBar key={currentQuestion.questionId} totalSeconds={currentQuestion.timeLimitSeconds} paused={questionLocked} />
        </div>
        {promptBlock}
        <div className="grid grid-cols-2 auto-rows-fr gap-3 flex-1 min-h-[45dvh]">
          {options.map((opt, i) => (
            <button
              key={i}
              disabled={isDisabled}
              aria-disabled={isDisabled || undefined}
              aria-label={`${answerLetter(i)}: ${optionAccessibleText(opt)}`}
              onClick={() => submit({ selectedIndex: i })}
              className={cn(
                ANSWER_TILE_BASE,
                'flex items-center justify-center transition-[transform,filter]',
                answerTileColor(i),
                tileState
              )}
            >
              <span aria-hidden="true" className="font-black leading-none text-[clamp(4rem,22vw,8rem)]">
                {answerLetter(i)}
              </span>
            </button>
          ))}
        </div>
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
            ANSWER_TILE_BASE,
            TRUE_TILE,
            'min-h-24 text-heading-2 w-full flex items-center justify-center gap-3 transition-[transform,filter]',
            tileState
          )}
        >
          <span aria-hidden="true">✓</span> True
        </button>
        <button
          disabled={isDisabled}
          aria-disabled={isDisabled || undefined}
          onClick={() => submit({ selectedValue: false })}
          className={cn(
            ANSWER_TILE_BASE,
            FALSE_TILE,
            'min-h-24 text-heading-2 w-full flex items-center justify-center gap-3 transition-[transform,filter]',
            tileState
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
      // Same full-viewport, letter-only layout as multiple choice (T9 R12); Submit sits below the grid.
      <div className="mx-auto w-full max-w-2xl min-h-dvh px-4 pt-16 pb-4 flex flex-col gap-3">
        <div className="pb-2">
          {questionLabel}
          <TimerBar key={currentQuestion.questionId} totalSeconds={currentQuestion.timeLimitSeconds} paused={questionLocked} />
        </div>
        {promptBlock}
        <p className="text-center text-fg-muted text-sm">Select all that apply</p>
        <div className="grid grid-cols-2 auto-rows-fr gap-3 flex-1 min-h-[40dvh]">
          {options.map((opt, i) => {
            const isSelected = selectedIndices.has(i);
            return (
              <button
                key={i}
                disabled={isDisabled}
                aria-disabled={isDisabled || undefined}
                aria-pressed={isSelected}
                aria-label={`${answerLetter(i)}: ${optionAccessibleText(opt)}`}
                onClick={() => toggleIndex(i)}
                className={cn(
                  ANSWER_TILE_BASE,
                  'relative flex items-center justify-center transition-[transform,filter]',
                  answerTileColor(i),
                  // Selection ring in fg, drawn outside the tile against the canvas (≥13:1, both themes).
                  isSelected && 'ring-4 ring-fg',
                  // After submit/lock, selected options keep full colour and the ring so the pick stays visible.
                  isDisabled ? (isSelected ? 'cursor-not-allowed' : TILE_DISABLED) : TILE_ENABLED
                )}
              >
                <span aria-hidden="true" className="font-black leading-none text-[clamp(4rem,22vw,8rem)]">
                  {answerLetter(i)}
                </span>
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="absolute top-2 right-2 flex h-9 w-9 items-center justify-center rounded-full bg-fg text-canvas text-xl font-black"
                  >
                    ✓
                  </span>
                )}
              </button>
            );
          })}
        </div>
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
