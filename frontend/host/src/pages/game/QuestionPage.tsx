import { useEffect, useState } from 'react';
import { useGame } from './GameLayout';
import { Button } from '../../components/ui/button';
import { TimerBar } from '../../components/ui/TimerBar';
import { Badge } from '../../components/ui/badge';
import { ANSWER_TILE_BASE, FALSE_TILE, TRUE_TILE, answerLetter, answerTileColor } from '../../components/ui/answerTiles';
import { cn } from '../../lib/utils';
import type { OptionItem } from '../../types/game';

// One answer option on a projected tile: its text, or its image on a light plate (T8 shapes,
// including a plain string saved before T8). Per-file helper, like ResultsPage's OptionBarContent.
function TileOptionContent({ opt, textSize }: { opt: OptionItem; textSize: string }) {
  const [failed, setFailed] = useState(false);
  if (typeof opt === 'string') return <span className={cn(textSize, 'line-clamp-2')}>{opt}</span>;
  if (opt.type === 'image') {
    if (failed) return <span className="text-xl italic">Image failed to load</span>;
    return (
      <span className="rounded-md bg-qr-plate p-1 inline-flex">
        <img
          src={`data:${opt.contentType};base64,${opt.data}`}
          onError={() => setFailed(true)}
          alt=""
          className="max-h-[12vh] max-w-full object-contain"
        />
      </span>
    );
  }
  return <span className={cn(textSize, 'line-clamp-2')}>{opt.value}</span>;
}

export default function QuestionPage() {
  const { currentQuestion, answeredCount, playerCount, allAnswered, answerPhaseEnded, questionLocked, lockedTimerSeconds, autoAdvance, emitAdvance, emitLockQuestion } = useGame();

  useEffect(() => {
    if (!autoAdvance || !answerPhaseEnded) return;
    const id = setTimeout(emitAdvance, 1500);
    return () => clearTimeout(id);
  }, [autoAdvance, answerPhaseEnded, emitAdvance]);

  if (!currentQuestion) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-xl text-fg-muted">Loading question…</p>
      </div>
    );
  }

  const typeLabel: Record<string, string> = {
    multiple_choice: 'Multiple Choice',
    true_false: 'True / False',
    fill_in_the_blank: 'Fill in the Blank',
    multi_select: 'Multi-Select',
    click_region: 'Click the Region',
    numeric_estimate: 'Numeric Estimate',
  };

  function editDistanceLabel(d: number): string {
    if (d === 0) return 'Exact spelling required';
    if (d === 1) return 'Up to 1 typo allowed';
    return `Up to ${d} typos allowed`;
  }

  const remainingSeconds = questionLocked && lockedTimerSeconds !== null
    ? lockedTimerSeconds
    : currentQuestion.startedAt
      ? Math.max(0, currentQuestion.timeLimitSeconds - (Date.now() - new Date(currentQuestion.startedAt).getTime()) / 1000)
      : currentQuestion.timeLimitSeconds;

  const options = currentQuestion.config.options ?? [];
  const isTrueFalse = currentQuestion.type === 'true_false';
  // Types with answer choices get the coloured answer grid along the bottom (T9 R8).
  const hasAnswerGrid = isTrueFalse
    || ((currentQuestion.type === 'multiple_choice' || currentQuestion.type === 'multi_select') && options.length > 0);

  const metaLine = (
    <div className="flex items-center gap-3 text-xl uppercase tracking-wider">
      <span className="text-fg-muted">
        Question {currentQuestion.questionNumber} of {currentQuestion.totalQuestions}
      </span>
      <span className="text-fg-muted">·</span>
      <span className="text-fg-muted">{typeLabel[currentQuestion.type] ?? currentQuestion.type}</span>
      <span className="text-fg-muted">·</span>
      <span className={currentQuestion.gradingType === 'COMPLETENESS' ? 'text-warning-fg' : 'text-link'}>
        {currentQuestion.gradingType === 'COMPLETENESS' ? 'Participation' : 'Accuracy'}
      </span>
      {currentQuestion.type === 'fill_in_the_blank' && currentQuestion.gradingType === 'ACCURACY' && (
        <>
          <span className="text-fg-muted">·</span>
          <span className="text-fg-muted normal-case">
            {editDistanceLabel(currentQuestion.editDistance ?? 0)}
          </span>
        </>
      )}
    </div>
  );

  const timer = (
    <div className="w-full max-w-3xl">
      <TimerBar
        key={currentQuestion.questionId}
        totalSeconds={currentQuestion.timeLimitSeconds}
        initialSeconds={remainingSeconds}
        paused={questionLocked}
      />
    </div>
  );

  // The media is the click_region tap image (the Host never showed it before T9 R18; the target
  // is not in the question payload, so this reveals nothing), otherwise the optional prompt image.
  const media = currentQuestion.type === 'click_region' && currentQuestion.config.image
    ? currentQuestion.config.image
    : currentQuestion.promptImage;
  const mediaSrc = media ? `data:${media.contentType};base64,${media.data}` : undefined;

  // The only flexible part of the info region (T9 R13/R18). The image box takes all the height
  // left (object-contain keeps the aspect ratio); a very long prompt scrolls inside this area
  // instead of spilling into the answer grid. Prompt and media keep their hide-on-lock behaviour.
  const promptArea = (
    <div className="flex-1 min-h-0 w-full max-w-7xl flex flex-col items-center gap-3 overflow-y-auto">
      {!questionLocked && (
        <>
          <h2 className="shrink-0 text-center text-stage-question text-fg">
            {currentQuestion.prompt}
          </h2>
          {mediaSrc && (
            <img
              src={mediaSrc}
              alt=""
              className="flex-1 min-h-[20vh] w-full object-contain"
            />
          )}
        </>
      )}
    </div>
  );

  // Answered count (and locked badge) always stacked above the controls, at every width (T9 R19).
  const statusRow = (
    <div className="flex flex-col items-center gap-3">
      <div className="text-fg-secondary text-heading-2 flex items-center">
        {answeredCount} / {playerCount} answered
        {allAnswered && <span className="ml-3 text-success-fg font-semibold">All answered!</span>}
        {questionLocked && <Badge tone="warning" size="lg" className="ml-3">Answers locked</Badge>}
      </div>
      <div className="flex gap-4">
        <Button
          size="xl"
          variant="secondary"
          onClick={emitLockQuestion}
          className="px-10"
        >
          {questionLocked ? 'Unlock Question' : 'Lock Question'}
        </Button>
        <Button size="xl" onClick={emitAdvance} className="px-10">
          Show Results
        </Button>
      </div>
    </div>
  );

  // More than four options need more rows, so the grid gets more height and smaller text.
  const manyOptions = options.length > 4;
  const tileLetter = manyOptions ? 'text-heading-1' : 'text-display-2';
  const tileText = manyOptions ? 'text-heading-2' : 'text-heading-1';

  return (
    <div className="h-screen flex flex-col">
      {/* Info region: everything above the answers (the whole screen for types without choices).
          lg:px-44 keeps it clear of the corner panel; pt-20 clears the compact pill below lg. */}
      <div className="flex-1 min-h-0 flex flex-col items-center gap-3 px-8 pt-20 pb-4 lg:px-44 lg:pt-6">
        <div className="shrink-0">{metaLine}</div>
        <div className="shrink-0 w-full flex justify-center">{timer}</div>
        {promptArea}
        <div className="shrink-0">{statusRow}</div>
      </div>

      {/* Answer region: full-width coloured 2-column grid along the bottom third (T9 R8, R18),
          set apart by a hairline (R13). Tiles stretch to fill their cells. */}
      {hasAnswerGrid && (
        <div className={cn('shrink-0 grid grid-cols-2 auto-rows-fr gap-4 px-6 pt-4 pb-6 border-t border-border', manyOptions ? 'h-[42vh]' : 'h-[33vh]')}>
          {isTrueFalse ? (
            <>
              <div className={cn(ANSWER_TILE_BASE, TRUE_TILE, 'flex items-center justify-center gap-4 text-display-1 min-h-0')}>
                <span aria-hidden="true">✓</span> True
              </div>
              <div className={cn(ANSWER_TILE_BASE, FALSE_TILE, 'flex items-center justify-center gap-4 text-display-1 min-h-0')}>
                <span aria-hidden="true">✗</span> False
              </div>
            </>
          ) : (
            options.map((opt, i) => (
              <div
                key={i}
                className={cn(ANSWER_TILE_BASE, answerTileColor(i), 'flex items-center gap-6 px-8 py-3 min-h-0 overflow-hidden')}
              >
                <span className={cn(tileLetter, 'font-black shrink-0')}>{answerLetter(i)}</span>
                <TileOptionContent opt={opt} textSize={tileText} />
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
