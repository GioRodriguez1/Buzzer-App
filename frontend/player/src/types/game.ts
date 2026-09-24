export interface SyncStatePayload {
  status: 'LOBBY' | 'IN_PROGRESS' | 'COMPLETED' | 'ABANDONED';
  playerCount: number;
  questionLocked?: boolean;
}

// The one canonical embedded-image shape (backend schemas/admin.py): data is raw base64, never
// a "data:" URI. Build the URI at render time: `data:${contentType};base64,${data}`.
export interface ImageValue { data: string; contentType: string }

// An option is normally {type, value|...}, but a question saved before T8 shipped and never
// re-edited since still has plain-string options — config passes through the socket verbatim,
// with no server-side migration, so both shapes can arrive.
export type OptionItem =
  | string
  | { type: 'text'; value: string }
  | { type: 'image'; data: string; contentType: string };

export interface PlayerJoinedPayload {
  playerCount: number;
}

export type QuestionType =
  | 'multiple_choice'
  | 'true_false'
  | 'fill_in_the_blank'
  | 'multi_select'
  | 'click_region'
  | 'numeric_estimate';

export interface QuestionPayload {
  questionId: number;
  questionNumber: number;
  totalQuestions: number;
  type: QuestionType;
  prompt: string;
  promptImage: ImageValue | null;
  config: { options?: OptionItem[]; maxLength?: number; image?: ImageValue; unit?: string };
  timeLimitSeconds: number;
  pointsValue: number;
}

export interface AnswerResultPayload {
  questionId: number;
  isCorrect: boolean;
  pointsAwarded: number;
  totalScore: number;
  alreadyAnswered?: boolean;
}

export type PlayerAnswerReveal =
  | { type: 'multiple_choice'; correctIndices: number[] }
  | { type: 'true_false'; correctValue: boolean }
  | { type: 'fill_in_the_blank'; acceptedAnswers: string[]; editDistance: number }
  | { type: 'completeness' }
  | { type: 'multi_select'; answerPoints: number[] }
  | {
      type: 'numeric_estimate';
      correctValue: number;
      fullCreditTolerance: number;
      partialCreditTolerance: number;
    }
  | {
      type: 'click_region';
      target: { x: number; y: number };
      fullCreditRadius: number;
      partialCreditRadius: number;
    };

export interface PlayerResultsPayload {
  questionId: number;
  answerReveal: PlayerAnswerReveal;
  yourPoints: number;
  isCorrect: boolean;
  yourScore: number;
  yourRank: number;
  playerCount: number;
}

export interface QuestionSummaryItem {
  questionId: number;
  prompt: string;
  promptImage: ImageValue | null;
  type: QuestionType;
  gradingType: 'ACCURACY' | 'COMPLETENESS';
  config: { options?: OptionItem[]; maxLength?: number; image?: ImageValue; unit?: string };
  pointsAwarded: number;
  maxPoints: number;
  answerTimeMs: number | null;
  playerAnswer: {
    selectedIndex?: number;
    selectedValue?: boolean;
    text?: string;
    selectedIndices?: number[];
    value?: number;
    point?: { x: number; y: number };
  } | null;
  answerReveal: PlayerAnswerReveal;
}

export interface PlayerGameOverPayload {
  yourFinalScore: number;
  yourFinalRank: number;
  playerCount: number;
  questionSummary: QuestionSummaryItem[];
}

export type PlayerPhase = 'lobby' | 'question' | 'feedback' | 'results' | 'gameover';
