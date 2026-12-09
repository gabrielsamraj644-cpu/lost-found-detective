/**
 * Gemini vision agent.
 *
 * One job: turn a photo into structured, comparable attributes. It must never
 * guess an owner, a name, or a price. If the photo is unclear it says so and
 * lowers its confidence instead of inventing detail.
 */
import { GoogleGenAI } from "@google/genai";
import { visionSchema, type VisionAttributes } from "../shared/types.ts";

const MODEL = process.env.GEMINI_MODEL ?? "gemini-2.0-flash";
const API_KEY = process.env.GEMINI_API_KEY ?? "";
const DEMO = process.env.DEMO_MODE === "1" || !API_KEY;
/** Never hold an HTTP request open on a slow model call. */
const GEMINI_TIMEOUT_MS = Number(process.env.GEMINI_TIMEOUT_MS) || 25_000;

export const visionModel = MODEL;
export const visionConfigured = !DEMO;

const PROMPT = `You are the vision agent inside a lost-and-found matching system.
Look at the photo of a single item and describe only what is visibly true.

Rules:
- Never invent an owner, a name, a price, or an event.
- If you cannot read text clearly, leave visibleText empty.
- "distinctiveMarks" means features that would separate this exact item from an
  identical model: scratches, stickers, a broken zip, a monogram, a crack, a
  custom patch. Skip generic statements like "black colour".
- "colors" should be the dominant colours as plain words, at most three.
- "visibleText" is only text you can actually read: a printed name, a roll
  number, a serial, a sticker label.
- "confidence" is how sure you are that the item is correctly identified and
  described. Use 0.3 or lower when the photo is blurry, dark, or ambiguous.
- "summary" is one neutral sentence about the object as seen.

Return JSON only.`;

interface VisionInput {
  bytes: Buffer;
  mimeType: string;
}

/** Strip markdown fences a model sometimes adds around JSON. */
function extractJson(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced?.[1] ?? raw;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end === -1) return body.trim();
  return body.slice(start, end + 1);
}

/** Deterministic placeholder used when no key is configured. */
function demoVision(input: VisionInput): VisionAttributes {
  const note = input.bytes.length
    ? "Demo mode is on, so the photo was stored but not analysed."
    : "No photo was attached.";
  return {
    category: "other",
    colors: [],
    brand: null,
    material: null,
    distinctiveMarks: [],
    visibleText: [],
    summary: note,
    confidence: 0,
  };
}

/**
 * Analyse one photo.
 *
 * Throws a typed error when the provider fails so the pipeline can record a
 * failed trace step instead of silently returning nothing.
 */
export async function analyseImage(input: VisionInput): Promise<VisionAttributes> {
  if (DEMO) return demoVision(input);

  const ai = new GoogleGenAI({ apiKey: API_KEY, httpOptions: { timeout: GEMINI_TIMEOUT_MS } });
  const response = await ai.models.generateContent({
    model: MODEL,
    contents: [
      {
        role: "user",
        parts: [
          { text: PROMPT },
          {
            inlineData: {
              mimeType: input.mimeType,
              data: input.bytes.toString("base64"),
            },
          },
        ],
      },
    ],
    config: {
      responseMimeType: "application/json",
      temperature: 0.1,
    },
  });

  const text = response.text ?? "";
  if (!text.trim()) throw new Error("The vision model returned an empty response.");

  const parsed = visionSchema.safeParse(JSON.parse(extractJson(text)));
  if (!parsed.success) {
    throw new Error(`The vision model returned an unexpected shape: ${parsed.error.message}`);
  }

  const data = parsed.data;
  return {
    category: normaliseCategory(data.category),
    colors: data.colors.slice(0, 3),
    brand: data.brand,
    material: data.material,
    distinctiveMarks: data.distinctiveMarks.slice(0, 6),
    visibleText: data.visibleText.slice(0, 6),
    summary: data.summary || "The photo was analysed, but no summary was returned.",
    confidence: data.confidence,
  };
}

const CATEGORY_ALIASES: Record<string, VisionAttributes["category"]> = {
  "id card": "id-card",
  id: "id-card",
  badge: "id-card",
  card: "id-card",
  mobile: "phone",
  smartphone: "phone",
  cellphone: "phone",
  notebook: "laptop",
  computer: "laptop",
  macbook: "laptop",
  backpack: "bag",
  rucksack: "bag",
  purse: "wallet",
  keys: "keys",
  keychain: "keys",
  specs: "accessory",
  glasses: "accessory",
  bottle: "other",
};

function normaliseCategory(raw: string): VisionAttributes["category"] {
  const key = raw.toLowerCase().trim();
  const allowed = [
    "id-card", "phone", "laptop", "bag", "wallet", "keys",
    "book", "clothing", "accessory", "other",
  ] as const;
  if ((allowed as readonly string[]).includes(key)) {
    return key as VisionAttributes["category"];
  }
  return CATEGORY_ALIASES[key] ?? "other";
}

