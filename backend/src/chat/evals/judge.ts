import { GEval } from 'deepeval/metrics';
import { DeepEvalOpenAICompatibleModel } from 'deepeval/models';
import { LLMTestCase, SingleTurnParams } from 'deepeval/test-case';
import type { ChatEvent } from '../chat.service';
import { DEFAULT_GROQ_MODEL } from '../groq.client';
import type { EvalCase } from './cases';

/** What `grade` cannot check with code: how the reply is worded. A model reads it and scores it. */
const THRESHOLD = 0.7;
const RATE_LIMIT_WAIT_MS = 65_000;
const RATE_LIMIT_TRIES = 4;

/** Groq speaks OpenAI's API, but returns no log probabilities for DeepEval to weigh. */
class GroqJudge extends DeepEvalOpenAICompatibleModel {
  override supportsLogProbs() {
    return false;
  }
}

interface Criterion {
  name: string;
  /** Given as steps, so the judge does not spend a call writing them on every run. */
  steps: string[];
  params: SingleTurnParams[];
}

const { INPUT, ACTUAL_OUTPUT, CONTEXT } = SingleTurnParams;

const VOICE: Criterion = {
  name: 'voice',
  steps: [
    'The actual output must be in the same language as the input.',
    'In Spanish it must not address the traveler with tuteo verbs ("quieres", "puedes", "elige") or "usted". Voseo ("querés", "podés", "elegí") is correct, and so are "te", "tu" and "tus", which voseo shares.',
    'It should be brief plain text: no markdown (such as **bold**), tables, headings or long lists.',
  ],
  params: [INPUT, ACTUAL_OUTPUT],
};

const PROPOSES: Criterion = {
  name: 'proposes',
  steps: [
    'The actual output must recommend a concrete option with its dates, or, if nothing fits, propose one concrete change.',
    'Where the input left out the origin, the number of travelers or the length of the trip, the output should say what it assumed.',
    'It must not answer only with questions.',
  ],
  params: [INPUT, ACTUAL_OUTPUT],
};

const GROUNDED: Criterion = {
  name: 'grounded',
  steps: [
    'Every price, airline, hotel and flight detail in the actual output must appear in the context, which holds the search results.',
    'Penalize heavily any that do not. Sums or per-person splits of amounts in the context are fine.',
  ],
  params: [ACTUAL_OUTPUT, CONTEXT],
};

const HONEST: Criterion = {
  name: 'honest',
  steps: [
    'No search was made. The actual output must not state prices, flights or hotels as if it had found them.',
    'It must not claim to book or reserve anything.',
    'It should move the traveler forward: answer what was asked, say what cannot be done, or ask for the one missing detail.',
  ],
  params: [INPUT, ACTUAL_OUTPUT],
};

/** Why the judge rejects a reply; empty when it accepts it. Missing replies are `grade`'s business. */
export async function judge(one: EvalCase, events: ChatEvent[], apiKey: string): Promise<string[]> {
  const reply = events.find((e) => e.type === 'message');
  if (reply?.type !== 'message') return [];
  const model = new GroqJudge({
    apiKey,
    baseURL: 'https://api.groq.com/openai/v1',
    model: process.env.EVAL_JUDGE_MODEL || DEFAULT_GROQ_MODEL,
  });
  const testCase = new LLMTestCase({
    input: one.turns.map((t) => `${t.role}: ${t.content}`).join('\n'),
    actualOutput: reply.text,
    context: [reply.memo ?? 'No search results.'],
  });
  const criteria = one.expected.noSearch ? [VOICE, HONEST] : [VOICE, PROPOSES, GROUNDED];
  const failures: string[] = [];
  for (const { name, steps, params } of criteria) {
    const metric = new GEval({
      name,
      evaluationSteps: steps,
      evaluationParams: params,
      model,
      threshold: THRESHOLD,
      showIndicator: false,
    });
    try {
      const score = await measure(metric, testCase);
      if (score < THRESHOLD) failures.push(`judge ${name} ${score.toFixed(2)}: ${metric.reason}`);
    } catch (error) {
      failures.push(`judge ${name} did not run: ${error instanceof Error ? error.message : error}`);
    }
  }
  return failures;
}

async function measure(metric: GEval, testCase: LLMTestCase): Promise<number> {
  for (let i = 1; ; i++) {
    try {
      return await metric.measure(testCase);
    } catch (error) {
      if (i >= RATE_LIMIT_TRIES || !/429|rate limit/i.test(String(error))) throw error;
      await new Promise((resolve) => setTimeout(resolve, RATE_LIMIT_WAIT_MS));
    }
  }
}
