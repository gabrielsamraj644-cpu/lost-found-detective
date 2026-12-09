/**
 * Report form.
 *
 * Deliberately plain underneath: labelled inputs, a real file input, and
 * client-side validation that mirrors the server schema so people get fast
 * feedback without a round trip.
 */
import { useMemo, useRef, useState } from "react";
import type { Category, ItemKind } from "../../shared/catalogue.ts";
import { CATEGORIES } from "../../shared/catalogue.ts";

export interface ReportDraft {
  kind: ItemKind;
  title: string;
  description: string;
  category: Category;
  colors: string[];
  brand: string;
  distinctiveMarks: string[];
  location: string;
  occurredAt: string;
  reporterName: string;
  reporterContact: string;
  photo: File | null;
}

const EMPTY: ReportDraft = {
  kind: "lost",
  title: "",
  description: "",
  category: "other",
  colors: [],
  brand: "",
  distinctiveMarks: [],
  location: "",
  occurredAt: "",
  reporterName: "",
  reporterContact: "",
  photo: null,
};

const COLOR_OPTIONS = [
  "Black", "White", "Grey", "Silver", "Red", "Maroon", "Orange",
  "Yellow", "Gold", "Green", "Blue", "Navy", "Purple", "Pink", "Brown",
];

const CATEGORY_LABELS: Record<Category, string> = {
  "id-card": "ID card / badge",
  phone: "Phone",
  laptop: "Laptop / tablet",
  bag: "Bag / backpack",
  wallet: "Wallet / purse",
  keys: "Keys",
  book: "Book / notebook",
  clothing: "Clothing",
  accessory: "Accessory",
  other: "Something else",
};

/** Local datetime string for `datetime-local`, offset by the given hours. */
export function localDateTimeValue(offsetHours = 0): string {
  const date = new Date(Date.now() - offsetHours * 3_600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export interface ReportFormProps {
  submitting: boolean;
  onSubmit: (draft: ReportDraft) => Promise<boolean>;
}

export function ReportForm({ submitting, onSubmit }: ReportFormProps) {
  const [draft, setDraft] = useState<ReportDraft>(() => ({
    ...EMPTY,
    occurredAt: localDateTimeValue(2),
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const previewUrl = useMemo(
    () => (draft.photo ? URL.createObjectURL(draft.photo) : null),
    [draft.photo],
  );

  const set = <K extends keyof ReportDraft>(key: K, value: ReportDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setErrors((current) => {
      if (!current[key as string]) return current;
      const next = { ...current };
      delete next[key as string];
      return next;
    });
  };

  const toggleColor = (color: string) => {
    setDraft((current) => {
      const has = current.colors.includes(color);
      return {
        ...current,
        colors: has
          ? current.colors.filter((c) => c !== color)
          : [...current.colors, color].slice(0, 4),
      };
    });
  };

  const validate = (): boolean => {
    const next: Record<string, string> = {};
    if (draft.title.trim().length < 3) next.title = "Give the item a short title.";
    if (draft.description.trim().length < 10) {
      next.description = "Describe the item in at least 10 characters.";
    }
    if (draft.location.trim().length < 2) next.location = "Where was it lost or found?";
    if (!draft.occurredAt) next.occurredAt = "When did this happen?";
    if (!draft.reporterName.trim()) next.reporterName = "Your name is required.";
    if (draft.reporterContact.trim().length < 3) {
      next.reporterContact = "Add an email or phone number so you can be contacted.";
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!validate()) return;
    const ok = await onSubmit(draft);
    if (ok) {
      setDraft({ ...EMPTY, kind: draft.kind, occurredAt: localDateTimeValue(2) });
      setErrors({});
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const acceptFile = (file: File | undefined) => {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setErrors((c) => ({ ...c, photo: "Use a JPG, PNG or WebP photo." }));
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setErrors((c) => ({ ...c, photo: "The photo must be 8 MB or smaller." }));
      return;
    }
    set("photo", file);
  };

  return (
    <form className="form" onSubmit={handleSubmit} noValidate>
      <div className="field">
        <span className="field-label" id="kind-label">
          What are you reporting?
        </span>
        <div className="segmented" role="group" aria-labelledby="kind-label">
          <button
            type="button"
            data-kind="lost"
            aria-pressed={draft.kind === "lost"}
            onClick={() => set("kind", "lost")}
          >
            I lost something
          </button>
          <button
            type="button"
            data-kind="found"
            aria-pressed={draft.kind === "found"}
            onClick={() => set("kind", "found")}
          >
            I found something
          </button>
        </div>
      </div>

      <div className="field">
        <label htmlFor="title">Item title</label>
        <input
          id="title"
          className="control"
          value={draft.title}
          onChange={(e) => set("title", e.target.value)}
          placeholder="Black backpack with a blue tag"
          maxLength={120}
          aria-invalid={Boolean(errors.title)}
          aria-describedby={errors.title ? "title-error" : undefined}
          required
        />
        {errors.title && (
          <p className="field-error" id="title-error" role="alert">
            {errors.title}
          </p>
        )}
      </div>

      <div className="field">
        <label htmlFor="description">
          Description <span className="field-hint">— anything that makes it recognisable</span>
        </label>
        <textarea
          id="description"
          className="control"
          value={draft.description}
          onChange={(e) => set("description", e.target.value)}
          placeholder="Navy canvas backpack, one broken zip on the front pocket, a small keychain on the strap."
          maxLength={1200}
          aria-invalid={Boolean(errors.description)}
          aria-describedby={errors.description ? "description-error" : undefined}
          required
        />
        {errors.description && (
          <p className="field-error" id="description-error" role="alert">
            {errors.description}
          </p>
        )}
      </div>

      <div className="form-grid">
        <div className="field">
          <label htmlFor="category">Category</label>
          <select
            id="category"
            className="control"
            value={draft.category}
            onChange={(e) => set("category", e.target.value as Category)}
          >
            {CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {CATEGORY_LABELS[category]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="brand">
            Brand <span className="field-hint">— optional</span>
          </label>
          <input
            id="brand"
            className="control"
            value={draft.brand}
            onChange={(e) => set("brand", e.target.value)}
            placeholder="Wildcraft"
            maxLength={60}
          />
        </div>
      </div>

      <div className="field">
        <span className="field-label" id="colors-label">
          Colours
        </span>
        <div className="chip-row" role="group" aria-labelledby="colors-label">
          {COLOR_OPTIONS.map((color) => (
            <button
              key={color}
              type="button"
              className="chip"
              aria-pressed={draft.colors.includes(color)}
              onClick={() => toggleColor(color)}
            >
              {color}
            </button>
          ))}
        </div>
      </div>

      <div className="form-grid">
        <div className="field">
          <label htmlFor="location">Where</label>
          <input
            id="location"
            className="control"
            value={draft.location}
            onChange={(e) => set("location", e.target.value)}
            placeholder="Library, second floor"
            maxLength={160}
            aria-invalid={Boolean(errors.location)}
            aria-describedby={errors.location ? "location-error" : undefined}
            required
          />
          {errors.location && (
            <p className="field-error" id="location-error" role="alert">
              {errors.location}
            </p>
          )}
        </div>
        <div className="field">
          <label htmlFor="occurredAt">When</label>
          <input
            id="occurredAt"
            className="control"
            type="datetime-local"
            value={draft.occurredAt}
            onChange={(e) => set("occurredAt", e.target.value)}
            aria-invalid={Boolean(errors.occurredAt)}
            aria-describedby={errors.occurredAt ? "when-error" : undefined}
            required
          />
          {errors.occurredAt && (
            <p className="field-error" id="when-error" role="alert">
              {errors.occurredAt}
            </p>
          )}
        </div>
      </div>

      <div className="field">
        <span className="field-label" id="photo-label">
          Photo <span className="field-hint">— optional, but it makes matching far stronger</span>
        </span>
        <div
          className={`dropzone${dragging ? " is-over" : ""}`}
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            acceptFile(e.dataTransfer.files[0]);
          }}
        >
          <strong>Drop a photo here, or choose one</strong>
          <span>JPG, PNG or WebP · up to 8 MB</span>
          <input
            ref={fileRef}
            id="photo"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            aria-labelledby="photo-label"
            onChange={(e) => acceptFile(e.target.files?.[0])}
          />
        </div>
        {previewUrl && (
          <div className="preview">
            <img src={previewUrl} alt={`Preview of ${draft.photo?.name ?? "the selected photo"}`} />
            <span className="preview-name">{draft.photo?.name}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ marginLeft: "auto" }}
              onClick={() => set("photo", null)}
            >
              Remove
            </button>
          </div>
        )}
        {errors.photo && (
          <p className="field-error" role="alert">
            {errors.photo}
          </p>
        )}
      </div>

      <div className="form-grid">
        <div className="field">
          <label htmlFor="reporterName">Your name</label>
          <input
            id="reporterName"
            className="control"
            value={draft.reporterName}
            onChange={(e) => set("reporterName", e.target.value)}
            autoComplete="name"
            maxLength={80}
            aria-invalid={Boolean(errors.reporterName)}
            aria-describedby={errors.reporterName ? "name-error" : undefined}
            required
          />
          {errors.reporterName && (
            <p className="field-error" id="name-error" role="alert">
              {errors.reporterName}
            </p>
          )}
        </div>
        <div className="field">
          <label htmlFor="reporterContact">Contact</label>
          <input
            id="reporterContact"
            className="control"
            value={draft.reporterContact}
            onChange={(e) => set("reporterContact", e.target.value)}
            placeholder="you@college.edu"
            autoComplete="email"
            maxLength={120}
            aria-invalid={Boolean(errors.reporterContact)}
            aria-describedby={errors.reporterContact ? "contact-error" : undefined}
            required
          />
          {errors.reporterContact && (
            <p className="field-error" id="contact-error" role="alert">
              {errors.reporterContact}
            </p>
          )}
        </div>
      </div>

      <div className="form-foot">
        <button className="btn btn-primary" type="submit" disabled={submitting}>
          {submitting ? "Running agents…" : "Submit report"}
        </button>
        <p className="form-note">
          Nothing is published publicly. Contact details are only used after ownership is verified.
        </p>
      </div>
    </form>
  );
}
