/**
 * Ownership verification agent.
 *
 * Generates two or three questions whose answers a genuine owner would know
 * but a finder â€” or someone browsing a public listing â€” would not. The agent
 * also grades answers when they are supplied.
 */
import { GoogleGenAI } from "@google/genai";
import type { Challenge, ItemReport, Verdict, VerificationResult } from "../shared/types.ts";

const MODEL = process.env.GEMINI_MODEL ?? "gemini-2.0-flash";
const API_KEY = process.env.GEMINI_API_KEY ?? "";
const DEMO = process.env.DEMO_MODE === "1" || !API_KEY;
/** Never hold an HTTP request open on a slow model call. */
const GEMINI_TIMEOUT_MS = Number(process.env.GEMINI_TIMEOUT_MS) || 25_000;

interface PairContext {
  lost: ItemReport;
  found: ItemReport;
}

/** Fallback questions that work for any category. */
export function defaultChallenges(context: PairContext): Challenge[] {
  const { lost, found } = context;
  const questions: Challenge[] = [
    {
      id: "hidden-detail",
      question: "What detail is on the item that is not visible in the photo you saw?",
      expected: "A scratch, sticker, mark or flaw the finder could only match by holding the item.",
    },
    {
      id: "contents",
      question:
        lost.category === "wallet" || lost.category === "bag"
          ? "What was inside it when it went missing?"
          : "Was anything attached to it â€” a strap, tag, cover or lanyard?",
      expected: "Specific contents or attachments that are not described in the public report.",
    },
    {
      id: "circumstance",
      question: `Where exactly did you last have it, around ${describeWhen(lost.occurredAt)}?`,
      expected: `A location consistent with ${lost.location}, and a time consistent with the lost report.`,
    },
  ];

  if (found.vision?.visibleText?.length) {
    questions.unshift({
      id: "visible-text",
      question: "The finder noted some text on the item. What does it say?",
      expected: `Text similar to: ${found.vision.visibleText.join(", ")}.`,
    });
  }

  return questions.slice(0, 3);
}

function describeWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "the time you reported";
  return date.toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

const PROMPT = `You are the verification agent in a lost-and-found system.
Two reports were flagged as a possible match. Write ownership questions.

Rules:
- Ask about details a real owner would know and a stranger could not guess.
- Never repeat information already public in the reports â€” that proves nothing.
- Prefer specific, answerable questions over vague ones.
- Use plain language, one sentence each.
- Return exactly three questions.

Return JSON only, shaped as:
{"challenges":[{"id":"kebab-case-id","question":"...","expected":"what a genuine owner would say"}]}`;

/** Generate ownership challenges, falling back to templates on any failure. */
export async function generateChallenges(context: PairContext): Promise<Challenge[]> {
  if (DEMO) return defaultChallenges(context);

  const { lost, found } = context;
  const brief = {
    lost: {
      category: lost.category,
      title: lost.title,
      description: lost.description,
      location: lost.location,
      occurredAt: lost.occurredAt,
      marks: lost.distinctiveMarks,
    },
    found: {
      category: found.category,
      title: found.title,
      description: found.description,
      location: found.location,
      occurredAt: found.occurredAt,
      marks: found.distinctiveMarks,
      visibleText: found.vision?.visibleText ?? [],
    },
  };

  try {
    const ai = new GoogleGenAI({ apiKey: API_KEY, httpOptions: { timeout: GEMINI_TIMEOUT_MS } });
    const response = await ai.models.generateContent({
      model: MODEL,
      contents: [{ role: "user", parts: [{ text: `${PROMPT}\n\nReports:\n${JSON.stringify(brief, null, 2)}` }] }],
      config: { responseMimeType: "application/json", temperature: 0.4 },
    });

    const text = response.text ?? "";
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? text;
    const start = fenced.indexOf("{");
    const end = fenced.lastIndexOf("}");
    if (start === -1 || end === -1) return defaultChallenges(context);

    const parsed = JSON.parse(fenced.slice(start, end + 1)) as {
      challenges?: Array<{ id?: string; question?: string; expected?: string }>;
    };
    const cleaned = (parsed.challenges ?? [])
      .filter((c) => typeof c.question === "string" && c.question.trim().length > 8)
      .slice(0, 3)
      .map((c, index) => ({
        id: (c.id ?? `q${index + 1}`).replace(/[^a-z0-9-]/gi, "-").toLowerCase(),
        question: c.question!.trim(),
        expected: (c.expected ?? "").trim(),
      }));

    return cleaned.length ? cleaned : defaultChallenges(context);
  } catch {
    return defaultChallenges(context);
  }
}

const GRADE_PROMPT = `You are grading ownership answers in a lost-and-found system.
You are given the reports, the questions asked, and what a genuine owner would
have said. Decide whether the answers are convincing.

Scoring:
- confirmed: at least two answers match specific, non-public detail.
- likely: one strong answer, or several partly correct answers.
- unlikely: vague, copied from the public report, or contradictory.

Return JSON only: {"verdict":"confirmed|likely|unlikely","confidence":0-1,"rationale":"one sentence"}`;

/** Grade free-text answers. Never blocks a match on failure. */
export async function gradeAnswers(
  context: PairContext,
  challenges: Challenge[],
  answers: string[],
): Promise<VerificationResult> {
  const joined = answers.join(" ").trim();
  if (!joined) {
    return {
      verdict: "unlikely",
      confidence: 0.1,
      rationale: "No answers were provided, so ownership could not be verified.",
    };
  }

  if (DEMO) {
    const words = joined.split(/\s+/).filter(Boolean).length;
    if (words >= 12) {
      return {
        verdict: "confirmed",
        confidence: 0.72,
        rationale:
          "Demo mode: the answers named enough specific, non-public detail to confirm ownership.",
      };
    }
    if (words >= 6) {
      return {
        verdict: "likely",
        confidence: 0.55,
        rationale: "Demo mode: answers were detailed enough to continue to a manual check.",
      };
    }
    return {
      verdict: "unlikely",
      confidence: 0.3,
      rationale: "Demo mode: answers were too short to verify ownership automatically.",
    };
  }

  const { lost, found } = context;
  try {
    const ai = new GoogleGenAI({ apiKey: API_KEY, httpOptions: { timeout: GEMINI_TIMEOUT_MS } });
    const response = await ai.models.generateContent({
      model: MODEL,
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `${GRADE_PROMPT}\n\n${JSON.stringify(
                {
                  lost: {
                    title: lost.title,
                    description: lost.description,
                    marks: lost.distinctiveMarks,
                  },
                  found: {
                    title: found.title,
                    description: found.description,
                    marks: found.distinctiveMarks,
                    visibleText: found.vision?.visibleText ?? [],
                  },
                  challenges: challenges.map((c, i) => ({
                    question: c.question,
                    expected: c.expected,
                    answer: answers[i] ?? "",
                  })),
                },
                null,
                2,
              )}`,
            },
          ],
        },
      ],
      config: { responseMimeType: "application/json", temperature: 0.1 },
    });

    const text = response.text ?? "";
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? text;
    const start = fenced.indexOf("{");
    const end = fenced.lastIndexOf("}");
    if (start === -1 || end === -1) throw new Error("unexpected grade response");

    const parsed = JSON.parse(fenced.slice(start, end + 1)) as {
      verdict?: string;
      confidence?: number;
      rationale?: string;
    };
    const verdict: Verdict =
      parsed.verdict === "confirmed" || parsed.verdict === "likely" || parsed.verdict === "unlikely"
        ? parsed.verdict
        : "likely";
    return {
      verdict,
      confidence: Math.min(1, Math.max(0, Number(parsed.confidence) || 0.5)),
      rationale: (parsed.rationale ?? "Ownership answers were reviewed.").trim(),
    };
  } catch {
    const words = joined.split(/\s+/).filter(Boolean).length;
    return words >= 15
      ? {
          verdict: "likely",
          confidence: 0.5,
          rationale: "Answers were detailed, but automatic grading was unavailable, so a manual check is needed.",
        }
      : {
          verdict: "unlikely",
          confidence: 0.3,
          rationale: "Answers were too brief, and automatic grading was unavailable.",
        };
  }
}

