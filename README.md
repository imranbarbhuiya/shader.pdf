# shader.pdf

A one-page resume with a 3D shader playground hidden inside the PDF.

https://github.com/user-attachments/assets/2ff93ee7-af90-4170-8ba3-5d0e6c2d99a8

The same file twice: on the left in macOS Quick Look, on the right in Chrome.

Open [`shader.pdf`](shader.pdf) in Chrome and move your pointer over the picture. Press **Open playground** and the ink floods the page. Pick a shape, then edit the shader text and watch it change as you type.

There is no WebGL, no canvas and no web page. It is one PDF file made of text and form fields.

> GitHub's preview and most other PDF viewers show the plain resume. Download the file and open it in Chrome to see it move.

## How it works

Chrome's PDF viewer can run JavaScript, but a PDF script has nothing to draw on. The one thing it can do quickly is change the text in a form field.

1. **The pixels are letters.** The PDF embeds a tiny font, made by [`src/font.ts`](src/font.ts), whose letters are dots in 24 sizes. A text field set in that font is a row of halftone dots.
2. **The colours are layers.** Each row has four fields on top of each other: cyan, magenta, yellow and white. Every dot belongs to one ink, and an ordered pattern mixes them, like print.
3. **The shapes are ray marched.** [`src/render.ts`](src/render.ts) finds the surface for each dot on the CPU. One wide ray per 4 x 4 block skips the empty space first, because Chrome runs PDF scripts without its optimizing compiler.
4. **The pointer is a grid of buttons.** Invisible buttons report when the pointer enters them, which is enough to turn the shape.
5. **It measures your computer.** On opening, it times a few small frames and picks how finely to trace the shape, then keeps adjusting. If the machine is too slow, the page stays a resume.

The first frame is also printed into the page as normal PDF drawing. If the script never runs, you still get a finished resume with selectable text.

## Where it moves

| Viewer | What you get |
| --- | --- |
| Chrome on macOS and Windows | The playground |
| macOS Preview and Quick Look | The plain resume |
| Firefox and other viewers | Meant to show the plain resume, not tested yet |

Other browsers built on Chromium may work if they use its PDF viewer.

## Make your own

You need [Bun](https://bun.sh).

```sh
bun install
bun run build                        # resume.json -> shader.pdf
bun run build my-resume.json me.pdf
```

`resume.json` is about me, so replace it with your details. The build stops with an error if the text does not fit on one page or uses a character the bundled fonts do not have.

Some mail filters and job application systems reject PDFs that contain scripts. Send those a plain one.

## Write a shader

A shader is one expression: the distance from the point `(x, y, z)` to the nearest surface, at time `t` in seconds. Try these in the playground:

```js
torus(x, y, z, 0.9, 0.3)
box(x, y, z, 0.7) - 0.15
blend(ball(x, y, z, 0.7), torus(x, z, y, 1.1, 0.12), 0.4)
knot(x, y, z, t) + 0.04*sin(20*x)
max(ball(x, y, z, 1.2), -box(x, y, z, 0.85))
```

Helpers: `ball`, `box`, `torus`, `knot`, `drop`, `gyroid`, `sponge`, `length` and `blend`, plus the usual `sin`, `cos`, `abs`, `min`, `max` and friends from `Math`. If a shape looks torn, multiply the whole expression by something like `0.6`.

## Credits

Set in [Archivo](https://github.com/Omnibus-Type/Archivo) and [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono), both under the SIL Open Font License in [`fonts/`](fonts).

MIT licensed.
