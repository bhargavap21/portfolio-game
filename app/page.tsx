import GameClient from "@/components/GameClient";
import Resume from "@/components/Resume";

export default function Home() {
  return (
    <>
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
