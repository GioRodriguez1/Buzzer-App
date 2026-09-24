import { useEffect, useState } from 'react';
import { useGame } from './GameLayout';
import { Button } from '../../components/ui/button';
import { buildBuckets } from './GameOverPage';
import type { AnswerReveal, ImageValue, OptionItem } from '../../types/game';

const RESULTS_DISPLAY_SECONDS = 10;

function optionLabel(i: number): string {
  return String.fromCharCode(65 + i);
}

function toDataUri(image: ImageValue): string {
  return `data:${image.contentType};base64,${image.data}`;
}

// Renders one option's content for a bar's label: its text, its thumbnail, or (a question saved
// before T8 and never re-edited) a plain string.
function OptionBarContent({ opt }: { opt: OptionItem }) {
  if (typeof opt === 'string') return <>{opt}</>;
  if (opt.type === 'image') {
    return <img src={toDataUri(opt)} alt="" className="h-8 w-8 rounded object-cover inline-block align-middle" />;
  }
  return <>{opt.value}</>;
}

// ---------------------------------------------------------------------------
// Levenshtein distance — used to colour word-cloud entries for FITB questions
// ---------------------------------------------------------------------------

function levenshtein(a: string, b: string): number {
  const m = a.length, n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
  );
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] =
        a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
}

// ---------------------------------------------------------------------------
// Word Cloud — for fill_in_the_blank questions
// ---------------------------------------------------------------------------

interface WordCloudProps {
  distribution: Record<string, number>;
  answerReveal: AnswerReveal;
  totalAnswered: number;
  totalPlayers: number;
}

function WordCloud({ distribution, answerReveal, totalAnswered, totalPlayers }: WordCloudProps) {
  const entries = Object.entries(distribution).sort(([, a], [, b]) => b - a);
  const maxCount = Math.max(...entries.map(([, c]) => c), 1);

  const isAccuracy =
    'type' in answerReveal && answerReveal.type === 'fill_in_the_blank';
  const acceptedAnswers: string[] =
    isAccuracy && 'acceptedAnswers' in answerReveal
      ? (answerReveal as { type: 'fill_in_the_blank'; acceptedAnswers: string[]; editDistance: number }).acceptedAnswers.map(a => a.toLowerCase())
      : [];
  const editDistance: number =
    isAccuracy && 'editDistance' in answerReveal
      ? (answerReveal as { type: 'fill_in_the_blank'; acceptedAnswers: string[]; editDistance: number }).editDistance
      : 0;

  function sizeClass(count: number): string {
    const f = count / maxCount;
    if (f > 0.75) return 'text-5xl font-black';
    if (f > 0.5)  return 'text-4xl font-bold';
    if (f > 0.25) return 'text-3xl font-semibold';
    if (f > 0.1)  return 'text-2xl font-medium';
    return 'text-xl';
  }

  function isCorrectWord(word: string): boolean {
    if (!isAccuracy || acceptedAnswers.length === 0) return false;
    return acceptedAnswers.some(a => levenshtein(word.toLowerCase(), a) <= editDistance);
  }

  return (
    <div className="w-full max-w-3xl flex flex-col gap-4">
      {isAccuracy && acceptedAnswers.length > 0 && (
        <p className="text-center text-slate-400 text-base">
          Correct answer:{' '}
          <span className="text-green-400 font-semibold">
            {(answerReveal as { acceptedAnswers: string[] }).acceptedAnswers.join(' / ')}
            {editDistance > 0 && (
              <span className="text-slate-500 font-normal text-sm ml-1">(±{editDistance})</span>
            )}
          </span>
        </p>
      )}

      <div className="flex flex-wrap gap-x-5 gap-y-3 justify-center items-center min-h-32 p-4 bg-slate-800/40 rounded-2xl">
        {entries.map(([word, count]) => (
          <span
            key={word}
            title={`${count} player${count !== 1 ? 's' : ''}`}
            className={`${sizeClass(count)} transition-colors ${
              isCorrectWord(word) ? 'text-green-400' : 'text-slate-300'
            }`}
          >
            {word}
          </span>
        ))}
        {entries.length === 0 && (
          <p className="text-slate-600 text-sm">No answers submitted</p>
        )}
      </div>

      <p className="text-slate-500 text-sm text-right">
        {totalAnswered} / {totalPlayers} answered
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bar Chart — for multiple_choice and true_false
// ---------------------------------------------------------------------------

interface BarChartProps {
  bars: { letter: string; content: React.ReactNode | null; count: number; correct: boolean | null }[];
  totalAnswered: number;
  totalPlayers: number;
}

function AnswerBarChart({ bars, totalAnswered, totalPlayers }: BarChartProps) {
  const maxCount = Math.max(...bars.map(b => b.count), 1);

  return (
    <div className="w-full max-w-2xl space-y-3">
      {bars.map((bar, i) => {
        const pct = Math.round((bar.count / maxCount) * 100);
        const barColor =
          bar.correct === true
            ? 'bg-green-500'
            : bar.correct === false
            ? 'bg-slate-600'
            : 'bg-indigo-500';

        return (
          <div key={i} className="flex items-center gap-3">
            <span className="text-slate-300 font-bold font-mono w-8 text-right shrink-0">
              {bar.letter}
            </span>
            {bar.content !== null && (
              <span className="text-slate-300 font-semibold shrink-0 max-w-[8rem] truncate flex items-center">
                {bar.content}
              </span>
            )}
            <div className="flex-1 bg-slate-800 rounded-full h-10 overflow-hidden">
              <div
                className={`h-full rounded-full flex items-center justify-end pr-3 transition-all duration-500 ${barColor}`}
                style={{ width: `${Math.max(pct, bar.count > 0 ? 4 : 0)}%` }}
              >
                {bar.count > 0 && (
                  <span className="text-white font-bold text-sm">{bar.count}</span>
                )}
              </div>
            </div>
            {bar.correct === true && (
              <span className="text-green-400 text-sm font-semibold shrink-0">✓ Correct</span>
            )}
            {bar.count === 0 && bar.correct !== true && (
              <span className="text-slate-600 text-sm shrink-0">0</span>
            )}
          </div>
        );
      })}

      <p className="text-slate-500 text-sm text-right pt-1">
        {totalAnswered} / {totalPlayers} answered
      </p>
    </div>
  );
}

function buildBars(
  reveal: AnswerReveal,
  distribution: Record<string, number>,
  options: OptionItem[] | undefined,
): BarChartProps['bars'] {
  if (reveal.type === 'multiple_choice') {
    const opts = options ?? [];
    return opts.map((opt, i) => ({
      letter: optionLabel(i),
      content: <OptionBarContent opt={opt} />,
      count: distribution[String(i)] ?? 0,
      correct: reveal.correctIndices.includes(i),
    }));
  }

  if (reveal.type === 'multi_select') {
    const opts = options ?? [];
    return opts.map((opt, i) => ({
      letter: optionLabel(i),
      content: <OptionBarContent opt={opt} />,
      count: distribution[String(i)] ?? 0,
      correct: (reveal.answerPoints[i] ?? 0) > 0,
    }));
  }

  if (reveal.type === 'true_false') {
    return [
      { letter: 'True', content: null, count: distribution['true'] ?? 0, correct: reveal.correctValue === true },
      { letter: 'False', content: null, count: distribution['false'] ?? 0, correct: reveal.correctValue === false },
    ];
  }

  // completeness (non-FITB) — no right/wrong
  if (options && options.length > 0) {
    return options.map((opt, i) => ({
      letter: optionLabel(i),
      content: <OptionBarContent opt={opt} />,
      count: distribution[String(i)] ?? 0,
      correct: null,
    }));
  }

  if ('true' in distribution || 'false' in distribution) {
    return [
      { letter: 'True', content: null, count: distribution['true'] ?? 0, correct: null },
      { letter: 'False', content: null, count: distribution['false'] ?? 0, correct: null },
    ];
  }

  return [];
}

// ---------------------------------------------------------------------------
// Histogram — for numeric_estimate
// ---------------------------------------------------------------------------

interface NumericHistogramProps {
  distribution: Record<string, number>;
  // null under COMPLETENESS — there's no target value, every guess is equally "correct".
  correctValue: number | null;
  totalAnswered: number;
  totalPlayers: number;
}

function NumericHistogram({
  distribution,
  correctValue,
  totalAnswered,
  totalPlayers,
}: NumericHistogramProps) {
  const values: number[] = [];
  for (const [k, c] of Object.entries(distribution)) {
    for (let i = 0; i < c; i++) values.push(Number(k));
  }
  if (values.length === 0) {
    return <p className="text-slate-600 text-sm">No answers submitted</p>;
  }

  // buildBuckets assumes a 0-based integer range (it was built for score distributions), which
  // most numeric_estimate domains aren't (e.g. a "what year" guess sitting near 1969, not 0) — so
  // shift by the domain's own minimum before bucketing, then shift bucket labels back for display.
  const min = correctValue !== null ? Math.min(...values, correctValue) : Math.min(...values);
  const shifted = values.map((v) => Math.round(v - min));
  const correctShifted = correctValue !== null ? Math.round(correctValue - min) : null;
  const ceiling = Math.max(...shifted, correctShifted ?? 0, 1);
  const buckets = buildBuckets(shifted, ceiling);
  const maxCount = Math.max(...buckets.map((b) => b.count), 1);

  return (
    <div className="w-full max-w-2xl">
      <div className="flex items-end gap-2 h-40">
        {buckets.map((bucket, i) => {
          const heightPct = (bucket.count / maxCount) * 100;
          const containsCorrect =
            correctShifted !== null &&
            correctShifted >= bucket.rangeStart &&
            correctShifted <= bucket.rangeEnd;
          const rangeStart = bucket.rangeStart + min;
          const rangeEnd = bucket.rangeEnd + min;
          return (
            <div key={i} className="flex-1 flex flex-col items-center gap-1">
              <span className="text-slate-300 text-sm font-semibold">
                {bucket.count > 0 ? bucket.count : ''}
              </span>
              <div className="w-full bg-slate-800 rounded-t-lg relative" style={{ height: '120px' }}>
                <div
                  className={`absolute bottom-0 left-0 right-0 rounded-t-lg transition-all duration-500 ${
                    containsCorrect ? 'bg-green-500' : 'bg-indigo-500'
                  }`}
                  style={{ height: `${Math.max(heightPct, bucket.count > 0 ? 4 : 0)}%` }}
                />
              </div>
              <span className="text-slate-500 text-xs">
                {rangeStart === rangeEnd ? `${rangeStart}` : `${rangeStart}–${rangeEnd}`}
              </span>
            </div>
          );
        })}
      </div>
      {correctValue !== null && (
        <p className="text-slate-400 text-sm text-center mt-2">
          Correct value: <span className="text-green-400 font-semibold">{correctValue}</span>
        </p>
      )}
      <p className="text-slate-500 text-sm text-right mt-1">
        {totalAnswered} / {totalPlayers} answered
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Heatmap — for click_region
// ---------------------------------------------------------------------------

function ClickRegionHeatmap({
  imageUrl,
  distribution,
}: {
  imageUrl: string;
  distribution: Record<string, number>;
}) {
  const cells = Object.entries(distribution).map(([key, count]) => {
    const [xy, tier] = key.split(':');
    const [xs, ys] = xy.split('_');
    return { x: Number(xs), y: Number(ys), tier: tier as 'full' | 'partial' | 'miss' | 'any', count };
  });
  const maxCount = Math.max(...cells.map((c) => c.count), 1);
  // 'any' is a COMPLETENESS tap — no target to score against, so it's neither a hit nor a miss.
  const colorFor = (tier: string) =>
    tier === 'full' ? 'bg-green-500' :
    tier === 'partial' ? 'bg-amber-500' :
    tier === 'any' ? 'bg-indigo-500' : 'bg-red-500';

  return (
    <div className="relative inline-block max-w-2xl w-full">
      <img src={imageUrl} className="w-full rounded-2xl border border-slate-700" alt="" />
      {cells.map((cell, i) => (
        <div
          key={i}
          className={`absolute rounded-full pointer-events-none ${colorFor(cell.tier)}`}
          style={{
            left: `${cell.x * 100}%`,
            top: `${cell.y * 100}%`,
            width: '6%',
            height: '6%',
            transform: 'translate(-50%, -50%)',
            opacity: Math.max(0.25, cell.count / maxCount),
          }}
          title={`${cell.count} tap${cell.count !== 1 ? 's' : ''} (${cell.tier})`}
        />
      ))}
      {cells.length === 0 && (
        <p className="text-slate-600 text-sm mt-2">No answers submitted</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function ResultsPage() {
  const { questionResults, currentQuestion, autoAdvance, emitAdvance } = useGame();
  const [countdown, setCountdown] = useState(RESULTS_DISPLAY_SECONDS);

  const isLast = currentQuestion
    ? currentQuestion.questionNumber >= currentQuestion.totalQuestions
    : false;

  useEffect(() => {
    if (!autoAdvance) return;
    setCountdown(RESULTS_DISPLAY_SECONDS);
    const interval = setInterval(() => {
      setCountdown(prev => {
        if (prev <= 1) { clearInterval(interval); emitAdvance(); return 0; }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [autoAdvance, questionResults, emitAdvance]);

  const isFitb = currentQuestion?.type === 'fill_in_the_blank';
  const isNumeric = currentQuestion?.type === 'numeric_estimate';
  const isClickRegion = currentQuestion?.type === 'click_region';

  const bars =
    !isFitb && !isNumeric && !isClickRegion && questionResults
      ? buildBars(
          questionResults.answerReveal,
          questionResults.answerDistribution,
          currentQuestion?.config?.options,
        )
      : [];

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-8 gap-8">
      <h2 className="text-3xl font-bold text-slate-100">
        Question {currentQuestion?.questionNumber} Results
      </h2>

      {currentQuestion && (
        <p className="text-slate-300 text-xl text-center max-w-2xl">
          {currentQuestion.prompt}
        </p>
      )}

      {questionResults && isFitb ? (
        <WordCloud
          distribution={questionResults.answerDistribution}
          answerReveal={questionResults.answerReveal}
          totalAnswered={questionResults.totalAnswered}
          totalPlayers={questionResults.totalPlayers}
        />
      ) : questionResults && isNumeric ? (
        <NumericHistogram
          distribution={questionResults.answerDistribution}
          correctValue={
            questionResults.answerReveal.type === 'numeric_estimate'
              ? questionResults.answerReveal.correctValue
              : null
          }
          totalAnswered={questionResults.totalAnswered}
          totalPlayers={questionResults.totalPlayers}
        />
      ) : questionResults && isClickRegion && currentQuestion?.config.image ? (
        <ClickRegionHeatmap
          imageUrl={toDataUri(currentQuestion.config.image)}
          distribution={questionResults.answerDistribution}
        />
      ) : questionResults ? (
        <AnswerBarChart
          bars={bars}
          totalAnswered={questionResults.totalAnswered}
          totalPlayers={questionResults.totalPlayers}
        />
      ) : null}

      <div className="flex flex-col items-center gap-2">
        <Button size="lg" onClick={emitAdvance} className="px-10">
          {isLast ? 'Show Final Results' : 'Next Question'}
        </Button>
        {autoAdvance && (
          <p className="text-slate-500 text-sm tabular-nums">
            Auto-advancing in {countdown}s
          </p>
        )}
      </div>
    </div>
  );
}
