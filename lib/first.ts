/** What you need before you can walk: the page asks for these straight away (app/page.tsx), the game waits for them (stage 0). */
export const FIRST_MODELS = ["/models/home.glb", "/models/people/player.glb", "/models/people/anims.glb", "/models/people/moves.glb"];
export const FIRST_PICTURES = [
  ...["asphalt", "sidewalk", "grass", "plaza"].flatMap((s) => ["albedo", "normal", "arm"].map((k) => `/textures/ground/${s}_${k}.webp`)),
  ...["sand", "rock", "soil"].flatMap((s) => ["albedo", "normal"].map((k) => `/textures/ground/${s}_${k}.webp`)),
];
