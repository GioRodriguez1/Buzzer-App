import { useNavigate } from 'react-router-dom';
import { useGame } from './GameLayout';
import { Button } from '../../components/ui/button';
import { cn } from '../../lib/utils';
import type { OptionItem, PlayerAnswerReveal, QuestionSummaryItem } from '../../types/game';

// options[i] is text-or-image (or, for a question saved before T8 and never re-edited, a plain
// string); this function returns plain text for a one-line summary, so an image option gets a
// placeholder rather than an actual thumbnail here.
function optionText(opt: OptionItem | undefined): string {
  if (opt === undefined) return '';
  if (typeof opt === 'string') return opt;
  return opt.type === 'image' ? '📷 image' : opt.value;
}

function describePlayerAnswer(
  playerAnswer: {
    selectedIndex?: number;
    selectedValue?: boolean;
    text?: string;
    selectedIndices?: number[];
    value?: number;
    point?: { x: number; y: number };
  } | null,
  type: string,
  options: OptionItem[] | undefined,
): string {
  if (!playerAnswer) return 'No answer';
  if (type === 'multiple_choice') {
    const idx = playerAnswer.selectedIndex;
    if (typeof idx === 'number' && options && options[idx] !== undefined) {
      return `${String.fromCharCode(65 + idx)} — ${optionText(options[idx])}`;
    }
    return '?';
  }
  if (type === 'true_false') {
    return playerAnswer.selectedValue ? 'True' : 'False';
  }
  if (type === 'fill_in_the_blank') {
    return typeof playerAnswer.text === 'string' ? playerAnswer.text : '—';
  }
  if (type === 'multi_select') {
    const indices = playerAnswer.selectedIndices;
    if (!indices || indices.length === 0) return 'No selection';
    if (options) return indices.map(i => `${String.fromCharCode(65 + i)} — ${optionText(options[i])}`).join(', ');
    return indices.map(i => String.fromCharCode(65 + i)).join(', ');
  }
  if (type === 'numeric_estimate') {
    return typeof playerAnswer.value === 'number' ? String(playerAnswer.value) : '—';
  }
  if (type === 'click_region') {
    const point = playerAnswer.point;
    return point ? `(${point.x.toFixed(2)}, ${point.y.toFixed(2)})` : '—';
  }
  return '—';
}

function describeCorrectAnswer(
  answerReveal: PlayerAnswerReveal,
  options: OptionItem[] | undefined,
): string {
  if (answerReveal.type === 'multiple_choice') {
    const indices = answerReveal.correctIndices;
    if (options) {
      return indices.map(i => `${String.fromCharCode(65 + i)} — ${optionText(options[i])}`).join(', ');
    }
    return indices.map(i => String.fromCharCode(65 + i)).join(', ');
  }
  if (answerReveal.type === 'true_false') {
    return answerReveal.correctValue ? 'True' : 'False';
  }
  if (answerReveal.type === 'fill_in_the_blank') {
    const label = answerReveal.acceptedAnswers.join(' / ');
    return answerReveal.editDistance > 0 ? `${label} (±${answerReveal.editDistance})` : label;
  }
  if (answerReveal.type === 'multi_select') {
    const correct = answerReveal.answerPoints
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => p > 0)
      .map(({ i }) => options ? `${String.fromCharCode(65 + i)} — ${optionText(options[i])}` : String.fromCharCode(65 + i));
    return correct.join(', ');
  }
  if (answerReveal.type === 'numeric_estimate') {
    return String(answerReveal.correctValue);
  }
  // click_region: no clean one-line form for a 2D target — omitted by design.
  return '';
}

function outcomeFor(pointsAwarded: number, maxPoints: number): 'correct' | 'close' | 'incorrect' {
  if (pointsAwarded === maxPoints) return 'correct';
  if (pointsAwarded > 0) return 'close';
  return 'incorrect';
}

function QuestionRow({ item, index }: { item: QuestionSummaryItem; index: number }) {
  const options = item.config.options;
  const isCompleteness = item.answerReveal.type === 'completeness';
  const noAnswer = !item.playerAnswer;
  const result = outcomeFor(item.pointsAwarded, item.maxPoints);
  const isCorrect = !isCompleteness && !noAnswer && result === 'correct';
  const isClose = !isCompleteness && !noAnswer && result === 'close';
  const showCorrectAnswer = !isCompleteness && !isCorrect;

  const playerAnswerLabel = describePlayerAnswer(item.playerAnswer, item.type, options);
  const correctAnswerLabel = !isCompleteness
    ? describeCorrectAnswer(item.answerReveal, options)
    : '';

  return (
    <div className="bg-surface rounded-xl p-4 border border-border">
      <p className="text-eyebrow text-fg-muted uppercase mb-1">Q{index + 1}</p>
      <p className="text-fg text-body font-medium mb-3">{item.prompt}</p>

      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-fg-muted text-xs mb-0.5">Your answer</p>
          <div className="flex items-center gap-2">
            {noAnswer ? (
              <span className="text-fg-muted text-base" aria-hidden="true">—</span>
            ) : isCompleteness ? (
              <span className="text-link text-base" aria-hidden="true">●</span>
            ) : isCorrect ? (
              <span className="text-success-fg text-base">✓</span>
            ) : isClose ? (
              <span className="text-warning-fg text-base">~</span>
            ) : (
              <span className="text-danger-fg text-base">✗</span>
            )}
            <span className={cn(
              'text-sm font-semibold truncate',
              noAnswer ? 'text-fg-muted' :
              isCompleteness ? 'text-link' :
              isCorrect ? 'text-success-fg' :
              isClose ? 'text-warning-fg' : 'text-danger-fg'
            )}>
              {playerAnswerLabel}
            </span>
          </div>

          {showCorrectAnswer && correctAnswerLabel && (
            <p className="text-fg-muted text-xs mt-1">
              Correct: <span className="text-success-fg font-medium">{correctAnswerLabel}</span>
            </p>
          )}
        </div>

        <div className="text-right shrink-0">
          <p className={cn('text-sm font-bold', item.pointsAwarded > 0 ? 'text-success-fg' : 'text-fg-muted')}>
            +{item.pointsAwarded.toLocaleString()}
          </p>
          <p className="text-fg-muted text-xs">pts</p>
        </div>
      </div>
    </div>
  );
}

export default function GameOverPage() {
  const { gameOver } = useGame();
  const navigate = useNavigate();

  if (!gameOver) {
    return (
      <div className="min-h-screen flex items-center justify-center pt-16">
        <p className="text-fg-muted">Loading final results…</p>
      </div>
    );
  }

  const { yourFinalScore, yourFinalRank, playerCount, questionSummary } = gameOver;

  return (
    <div className="min-h-screen flex flex-col p-4 pt-16 gap-5 mx-auto w-full max-w-md">
      <div className="text-center pt-4 pb-2">
        <h1 className="text-display-2 text-fg">Game Over!</h1>
        <div className="mt-3 flex items-baseline justify-center gap-3">
          <span className="text-display-1 text-link">#{yourFinalRank}</span>
          <span className="text-fg-muted text-lg">of {playerCount}</span>
        </div>
        <p className="text-fg text-heading-2 mt-1">
          {yourFinalScore.toLocaleString()} pts
        </p>
      </div>

      <div className="flex flex-col gap-3 pb-4">
        <p className="text-eyebrow text-fg-muted uppercase tracking-widest text-center">Question Recap</p>
        {questionSummary.map((item, i) => (
          <QuestionRow key={item.questionId} item={item} index={i} />
        ))}
      </div>

      <div className="pb-6 flex justify-center">
        <Button
          variant="secondary"
          onClick={() => {
            localStorage.removeItem('token');
            navigate('/join');
          }}
        >
          Play Again
        </Button>
      </div>
    </div>
  );
}
