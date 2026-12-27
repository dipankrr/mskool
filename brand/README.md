# mSkool brand: Bookie

Bookie is the mSkool mascot: a blue book shaped like an "m".

## The one rule

**`brand/app-icon.svg` is the app icon.** Whatever is in that file becomes the icon on
iPhone, Android and the web build. Change the file, run the build, done.

```bash
pnpm brand:build
```

The phone shows a new icon only after a **new app build** (EAS or a store update).
An over-the-air update does not change the icon.

## Files

| File | What it is |
|---|---|
| `app-icon.svg` | The app icon. A plain 1024×1024 square; phones add the rounded corners. |
| `bookie/bookie-1-classic.svg` | Icon with eye style 1 |
| `bookie/bookie-2-sparkle.svg` | Icon with eye style 2 (the current app icon) |
| `bookie/bookie-4-pills.svg` | Icon with eye style 4 |
| `bookie/bookie-5-iris.svg` | Icon with eye style 5 |
| `bookie/mascot.svg` | Bookie alone on transparent, for the splash screen and in-app use |
| `bookie/bookie-mono.svg` | One-colour silhouette, for Android's themed icon, stamps and watermarks |
| `pattern/doodles.svg` | The education doodle pattern, each doodle its own layer |
| `build-icons.mjs` | Turns the SVGs into PNGs (run by `pnpm brand:build`) |

## What the build makes

All written to `apps/mobile/assets/images/`:

| From | To |
|---|---|
| `app-icon.svg` | `icon.png` (1024), `favicon.png` (48) |
| `app-icon.svg`, layers `background` + `doodles` | `android-icon-background.png` |
| `app-icon.svg`, every other layer | `android-icon-foreground.png`, shrunk to fit Android's safe circle |
| `bookie/bookie-mono.svg` | `android-icon-monochrome.png` |
| `bookie/mascot.svg` | `splash-icon.png`, `bookie.png` (family Home) |

## Common changes

**Use another eye style as the icon.** Copy, for example, `bookie/bookie-4-pills.svg`
over `app-icon.svg`, then run `pnpm brand:build`.

**Edit in Figma.**
1. Drag `app-icon.svg` onto a Figma canvas.
2. Edit it (colour, tilt, zoom, doodles…).
3. Select the whole 1024×1024 frame, then **Export → SVG**, and save it over `brand/app-icon.svg`.
4. Run `pnpm brand:build`.

Keep the layer named **`background`**. Android's back layer is cut from it; if it is
renamed, the build stops with a message saying so.

The mascot, mono and doodle files are separate. Editing the icon does not change them.
Export those too if you want them to match.

**Show the doodles on the icon.** The icon has a `doodles` layer at 0% opacity. Raise
its opacity in Figma (around 10–18%), export, build. On the icon they read as a faint
texture at phone size. They show best on bigger surfaces like the splash screen and
store screenshots.

**Back up your Figma work.** In Figma use **File → Save local copy** and keep it as
`brand/bookie/figma/bookie.fig`.

## Colours

The whole mascot uses four colours. Shading is done with see-through white and navy
on top of the main blue, so changing the blue recolours everything.

| Name | Hex | Used for |
|---|---|---|
| Blue | `#2F6BFF` | Body, depth, floor shadow, doodles |
| Navy | `#0E1A4F` | Pupils, shading, edges |
| White | `#FFFFFF` | Eyes, shine, background top |
| Tint | `#EAF0FB` | Background bottom |

In Figma, select everything and use **Selection colors** in the right panel to swap
a colour everywhere at once.

## Figma import notes

The soft blurs import as Figma layer blurs. The body's dark and light edges are two
blurred shapes clipped to the body (layers `edge-dark` and `edge-light` inside
`body-edges`). If any shading looks different after import, adjust it with Figma's
Effects panel.

iOS 26's layered glass icon (`apps/mobile/assets/expo.icon`) is not used yet; iOS
uses `icon.png`.
