# Tool 6: fal paper wash

- Local 512 × 512 WebP: Cobalt 5,644 bytes and Ochre 5,592 bytes (11,236 bytes total). The bundled files use the luminance from DOTGEVO's existing fal-generated paper samples and the existing blue/ochre palette. The sheet is sampled once, never tiled.
- Sources: `paper-reverse-fiber.webp` and `paper-reverse-warm.webp`, Nano Banana 2 Edit requests `01a24f75-3dee-7f92-9c4e-db0996e853de` and `01a24f75-3e34-7a23-9336-5f6888ab1f03`. No new generation.
- The existing 90 brush strokes reveal the stock in the existing CanvasTexture. Tools, 8-second cooldown, 3-second wash, and first two uses raising one stair each are unchanged. No new mesh, render pass, API dependency, or generation UI.
- If a local texture is missing or still loading when tool 6 runs, use that wash's original solid brush for its full duration. The fallback and tools 5 and 7 are untouched.
- Cobalt SHA-256: `6d20b12d7b0b5172545bc1476d87a14bf2420e7e082e31d37643fd81550a7883`
- Ochre SHA-256: `cd6e0ce4a91a80ffbfab30841e8a7a29af208c2e5f67c73920d1778d26da3110`
