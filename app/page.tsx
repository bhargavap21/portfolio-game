import GameClient from "@/components/GameClient";
import Resume from "@/components/Resume";
import { asset } from "@/lib/assets";
import { FIRST_MODELS, FIRST_PICTURES } from "@/lib/first";

export default function Home() {
  return (
    <>
      {[...FIRST_MODELS, ...FIRST_PICTURES].map((f) => (
        <link key={f} rel="preload" href={asset(f)} as="fetch" crossOrigin="anonymous" fetchPriority="low" />
      ))}
      <GameClient />
      {/* The resume is in the HTML too, for search engines and screen readers. */}
      <div className="sr-only">
        <Resume full />
      </div>
      {/* With JavaScript off there is no city: show the plain resume instead. */}
      <noscript>
        <style>{`.sr-only{position:static!important;width:auto!important;height:auto!important;clip:auto!important;overflow:visible!important;white-space:normal!important;margin:0 auto!important;max-width:760px;padding:24px}.boot{display:none}`}</style>
      </noscript>
    </>
  );
}
