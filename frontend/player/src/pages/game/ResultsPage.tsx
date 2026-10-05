import { useGame } from './GameLayout';
import type { OptionItem } from '../../types/game';

// options[i] is text-or-image (or, for a question saved before T8 and never re-edited, a plain
// string); this function returns plain text for a one-line summary, so an image option gets a
// placeholder rather than an actual thumbnail here.
function optionText(opt: OptionItem | undefined): string {
  if (opt === undefined) return '';
  if (typeof opt === 'string') return opt;
  return opt.type === 'image' ? '📷 image' : opt.value;
}

function describeAnswer(
  lastAnswerData: Record<string, unknown> | null,
  type: string,
  options: OptionItem[] | undefined,
  unit: string | undefined,
): string | null {
  if (!lastAnswerData) return null;
  if (type === 'multiple_choice') {
    const idx = lastAnswerData.selectedIndex;
    if (typeof idx === 'number' && options && options[idx] !== undefined) {
      return `${String.fromCharCode(65 + idx)} — ${optionText(options[idx])}`;
    }
  }
  if (type === 'true_false') {
    return lastAnswerData.selectedValue ? 'True' : 'False';
  }
  if (type === 'fill_in_the_blank') {
    return typeof lastAnswerData.text === 'string' ? lastAnswerData.text : null;
  }
  if (type === 'numeric_estimate') {
    return typeof lastAnswerData.value === 'number'
      ? `${lastAnswerData.value}${unit ? ` ${unit}` : ''}`
      : null;
  }
  if (type === 'click_region') {
    const x = lastAnswerData.x;
    const y = lastAnswerData.y;
    return typeof x === 'number' && typeof y === 'number'
      ? `tapped near (${x.toFixed(2)}, ${y.toFixed(2)})`
      : null;
  }
  return null;
}

type Outcome = 'recorded' | 'correct' | 'close' | 'incorrect';

function outcome(isCorrect: boolean, yourPoints: number, isCompleteness: boolean): Outcome {
  if (isCompleteness) return 'recorded';
  if (isCorrect) return 'correct';
  if (yourPoints > 0) return 'close';
  return 'incorrect';
}

export default function ResultsPage() {
  const { questionResults, currentQuestion, lastAnswerData } = useGame();

  if (!questionResults) {
    return (
      <div className="min-h-screen flex items-center justify-center pt-16">
        <p className="text-fg-muted">Loading results…</p>
      </div>
    );
  }

  const { answerReveal, yourPoints, isCorrect, yourScore, yourRank, playerCount } = questionResults;
  const answeredLabel = describeAnswer(
    lastAnswerData,
    currentQuestion?.type ?? '',
    currentQuestion?.config.options,
    currentQuestion?.config.unit,
  );
  const isCompleteness = answerReveal.type === 'completeness';
  const isFitb = answerReveal.type === 'fill_in_the_blank';
  const result = outcome(isCorrect, yourPoints, isCompleteness);

  const fitbAccepted: string[] =
    isFitb && 'acceptedAnswers' in answerReveal ? answerReveal.acceptedAnswers : [];

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 pt-16 gap-5 text-center">

      {/* Correct / Close / Wrong / Recorded */}
      {result === 'recorded' ? (
        <p className="text-link text-display-2">Answer recorded!</p>
      ) : result === 'correct' ? (
        <p className="text-success-fg text-display-2">Correct!</p>
      ) : result === 'close' ? (
        <p className="text-warning-fg text-display-2">Close!</p>
      ) : (
        <p className="text-danger-fg text-display-2">Incorrect</p>
      )}

      {/* What the player answered */}
      {answeredLabel && (
        <p className="text-fg-muted text-base">
          You answered: <span className="text-fg font-semibold">{answeredLabel}</span>
        </p>
      )}

      {/* Correct answer for FITB ACCURACY */}
      {isFitb && fitbAccepted.length > 0 && (
        <p className="text-fg-muted text-base">
          Correct: <span className="text-success-fg font-semibold">{fitbAccepted.join(' / ')}</span>
        </p>
      )}

      {/* Points for this question */}
      <p className="text-fg text-3xl font-bold">
        +{yourPoints.toLocaleString()} pts
      </p>

      {/* Running total and rank */}
      <div className="mt-2 space-y-1">
        <p className="text-fg-secondary text-lg">
          Total: <span className="font-bold text-fg">{yourScore.toLocaleString()}</span> pts
        </p>
        <p className="text-fg-muted text-base">
          Rank <span className="font-bold text-fg">#{yourRank}</span> of {playerCount}
        </p>
      </div>

      <p className="text-fg-muted text-sm mt-4">Waiting for next question…</p>
    </div>
  );
}
