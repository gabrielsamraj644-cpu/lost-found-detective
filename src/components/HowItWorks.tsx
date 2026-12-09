import { Reveal } from "./Reveal.tsx";

const STEPS = [
  {
    n: "(1)",
    title: <>An item gets <em>logged</em></>,
    body:
      "A finder uploads one photo and a sentence about where it turned up. The vision agent turns the photo into structured attributes — category, colours, marks, any text printed on it.",
  },
  {
    n: "(2)",
    title: <>The agents <em>match</em> it</>,
    body:
      "A lost report is scored against every open found report on six signals. Each candidate arrives with the reasons spelled out, so a match is never a mystery number.",
  },
  {
    n: "(3)",
    title: <>It goes <em>back</em></>,
    body:
      "The owner answers questions a stranger could not guess. On confirmation they get a collection code; the desk checks the code and hands the item over.",
  },
];

export function HowItWorks() {
  return (
    <section className="steps" id="how">
      <div className="container">
        <Reveal>
          <div className="section-head">
            <h2 className="display">
              How you get it <em>back</em>.
            </h2>
            <p>
              Three moves, four agents. Nothing is handed over on a score alone.
            </p>
          </div>
        </Reveal>

        <div className="step-grid">
          {STEPS.map((step) => (
            <Reveal key={step.n} className="step">
              <span className="step-num">{step.n}</span>
              <h3 className="display">{step.title}</h3>
              <p>{step.body}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
