import { useState } from "react";
import type { ClaimResponse } from "../../shared/types.ts";
import { api, ApiError } from "../api.ts";
import { Reveal } from "./Reveal.tsx";
import { TicketIcon } from "./Icons.tsx";

/**
 * Desk side of the handover.
 *
 * The owner shows a code; the desk types it here and sees exactly which item it
 * unlocks, who is collecting, and the first name to ask for. Contact details
 * never appear on this screen.
 */
export function DeskPanel() {
  const [code, setCode] = useState("");
  const [result, setResult] = useState<ClaimResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const lookup = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await api.claim(code));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "That code could not be checked.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="desk" id="claims">
      <div className="container">
        <Reveal>
          <div className="desk-card">
            <div className="desk-copy">
              <p className="eyebrow">At the desk</p>
              <h2 className="display">
                Collect an <em>item</em>.
              </h2>
              <p>
                A confirmed match issues a collection code. Type it here to see which item it
                unlocks and who should be asked for. No contact details are shown.
              </p>
            </div>

            <form className="desk-form" onSubmit={lookup}>
              <label className="field-label" htmlFor="claim-code">
                Collection code
              </label>
              <input
                id="claim-code"
                className="control code-input"
                value={code}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
                placeholder="LF-0000"
                maxLength={7}
                autoComplete="off"
                spellCheck={false}
                aria-describedby="claim-help"
              />
              <p id="claim-help" className="form-note">
                Codes look like <strong>LF-7K2Q</strong> and are issued once ownership is confirmed.
              </p>

              <div>
                <button className="btn btn-accent" type="submit" disabled={busy || !code.trim()}>
                  <TicketIcon />
                  {busy ? "Checking…" : "Check code"}
                </button>
              </div>

              <div role="status" aria-live="polite">
                {error && <p className="notice err" style={{ marginTop: 12 }}>{error}</p>}

                {result && (
                  <div className="desk-result" style={{ marginTop: 12 }}>
                    <span>
                      <b>{result.foundItem.title}</b> · found at {result.foundItem.location}
                    </span>
                    <span>
                      Ask for <b>{result.collectorName}</b>. Hand over only after checking the
                      code matches.
                    </span>
                  </div>
                )}
              </div>
            </form>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
