import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const readSrc = (rel: string) => readFileSync(resolve(root, rel), "utf8").replace(/\r\n/g, "\n");

describe("optimisation Événements — animations conservées en CSS GPU pur", () => {
  it("EventsScreen retire Framer Motion mais conserve toutes les animations d'entrée, hover, sparks et boucles après loopsReady", () => {
    const tsx = readSrc("components/scenes/EventsScreen.tsx");
    const css = readSrc("components/scenes/EventsScreen.module.css");

    expect(tsx).not.toContain('from "motion/react"');
    expect(tsx).toContain("useInventory()");
    expect(tsx).not.toContain("useEconomy()");
    expect(tsx).toContain("useLiveOpsEventsState()");
    expect(tsx).toContain("EventGalaCard = memo(");
    expect(tsx).toContain("loopsReady");
    expect(tsx).toContain("TER_SPARKS.map");

    // Animations visuelles conservées en CSS GPU pur
    expect(css).toContain("@keyframes eventsHudIn");
    expect(css).toContain("@keyframes galaCardIn");
    expect(css).toContain("@keyframes terSpotlightBreathe");
    expect(css).toContain("@keyframes terSparkDrift");
    expect(css).toContain("@keyframes ticketFoilSweep");
    expect(css).toContain("@keyframes galaSweep");
    expect(css).toContain(".scene :global(.njambo-asset-icon)");
  });

  it("EventDetailScreen retire Framer Motion, isole sentier/inspecteur, diffère les appels et passe lifeGemPulse sur GPU", () => {
    const tsx = readSrc("components/scenes/EventDetailScreen.tsx");
    const css = readSrc("components/scenes/EventDetailScreen.module.css");

    expect(tsx).not.toContain('from "motion/react"');
    expect(tsx).toContain("useLiveOpsEventsState()");
    expect(tsx).toContain("CampaignTrail = memo(");
    expect(tsx).toContain("StageInspectorCard = memo(");
    expect(tsx).toContain("loopsReady");
    expect(tsx).toContain("window.setTimeout(() => {\n      prefetchAssets(eventDetailManifest(event).critical);");

    // Toutes les animations conservées + lifeGemPulse 100 % GPU (plus de text-shadow animé)
    expect(css).toContain("@keyframes detailHudIn");
    expect(css).toContain("@keyframes trailNodeIn");
    expect(css).toContain("@keyframes consolePaneIn");
    expect(css).toContain("@keyframes inspectorSlideIn");
    expect(css).toContain("@keyframes pedestalSpin");
    expect(css).toContain("@keyframes mapSparkFloat");
    const lifeGemRule = css.match(/@keyframes lifeGemPulse\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(lifeGemRule).toContain("transform: scale(");
    expect(lifeGemRule).not.toContain("text-shadow");
  });

  it("EventCountdown partage une seule horloge 1 s et conserve le flip des secondes sans recréer le nœud DOM", () => {
    const tsx = readSrc("components/events/EventCountdown.tsx");
    const css = readSrc("components/events/EventCountdown.module.css");

    expect(tsx).toContain("subscribeSharedClock");
    expect(tsx).toContain("useSyncExternalStore");
    expect(tsx).not.toContain("key={unit.isSeconds");
    expect(tsx).toContain("styles.secPopA");
    expect(tsx).toContain("styles.secPopB");
    expect(css).toContain("@keyframes cdSecFlipA");
    expect(css).toContain("@keyframes cdSecFlipB");
    expect(css).toContain("contain: layout style;");
  });
});
