// Ship the static site unchanged, including originals opened by the viewer.
import { constants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'parse5';
import ts from 'typescript';
import '../gallery-data.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = join(root, 'dist');
const manifest = join(out, '.portfolio-build.json');
const site = new URL('https://portfolio.invalid/');
const files = new Set();
const media = /\.(?:avif|webp|gif|jpe?g|png|svg|ico|mov|mp4|webm|woff2?|ttf)$/i;
let refs = 0, pages = 0, editorialPages = 0, films = 0;

function inventory(dir = '') {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const name = join(dir, entry.name);
    if (entry.name.startsWith('.') || ['node_modules', 'dist', 'scripts'].includes(entry.name)) continue;
    if (entry.isDirectory()) inventory(name);
    else if (entry.isFile() && (media.test(name) || name === 'CNAME' || name === 'gallery-data.js' ||
      /\.html$/.test(name) || /^darkroom\/.+\.(?:js|css)$/.test(name) || /^thumbs\/.+\.json$/.test(name))) files.add(name);
  }
}
inventory();

function verify(value, from) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Empty reference in ' + from);
  if (/^data:/i.test(value)) return;
  const url = new URL(value, new URL(from, site));
  // Cloudflare injects its email decoder at the edge on the original light site.
  if (url.origin !== site.origin || url.pathname.startsWith('/cdn-cgi/')) return;
  const path = decodeURIComponent(url.pathname).replace(/^\//, '').replace(/\/$/, '/index.html') || 'index.html';
  // The old LIGHT homepage has copies of these helpers inlined. A build
  // that references them as external scripts also ships their source files.
  if (['tweaks-panel.jsx', 'fuh_data.js'].includes(path) && existsSync(join(root, path))) files.add(path);
  if (!files.has(path)) throw new Error(from + ' references a missing deployable file: ' + path);
  refs++;
}

function *walk(node) {
  if (node.tagName) yield node;
  for (const child of node.childNodes || []) yield* walk(child);
}

const {photos, editorials} = globalThis.portfolioGallery;
for (const photo of photos) {
  verify(photo.full, 'gallery-data.js');
  verify(photo.thumb, 'gallery-data.js');
}

for (const file of files) {
  if (file.endsWith('.html')) {
    pages++;
    const document = parse(readFileSync(join(root, file), 'utf8'), { scriptingEnabled: false });
    const galleries = new Map();
    for (const node of walk(document)) {
      const attrs = Object.fromEntries(node.attrs.map(({name, value}) => [name, value]));
      for (const key of ['href', 'src', 'poster', 'data-video', 'data-field-thumb']) {
        if (key in attrs) verify(attrs[key], file);
      }
      if (file === 'commercial.html' && attrs['data-video']) films++;
      if (node.tagName !== 'script') continue;
      const source = node.childNodes.map(n => n.value || '').join('');
      if (attrs.type === 'importmap') {
        for (const src of Object.values(JSON.parse(source).imports)) verify(src, file);
      }
      if (file === 'editorial.html' && attrs.type === 'application/json') galleries.set(attrs.id, JSON.parse(source));
    }
    if (file === 'editorial.html') for (const project of editorials) {
      const images = galleries.get(project.imagesElement);
      if (!Array.isArray(images) || !images.length) throw new Error('Missing editorial series: ' + project.name);
      for (const image of images) {
        editorialPages++;
        verify(typeof image === 'string' ? image : image.src, file);
        if (image.thumb) verify(image.thumb, file);
      }
    }
  } else if (file.endsWith('.js')) {
    const source = ts.createSourceFile(file, readFileSync(join(root, file), 'utf8'), ts.ScriptTarget.Latest);
    const visit = node => {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier)
        verify(node.moduleSpecifier.text, file);
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteral(node.arguments[0]))
        verify(node.arguments[0].text, file);
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
}

// Never remove a directory supplied by the user. Prune only files from our
// previous build manifest, and guard path traversal even in a modified manifest.
if (existsSync(out) && !existsSync(manifest) && readdirSync(out).length)
  throw new Error('dist contains files from outside this build. Move them before building.');
mkdirSync(out, {recursive: true});
const previous = existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : [];
for (const name of previous) {
  const target = resolve(out, name);
  if (target.startsWith(out + sep) && !files.has(name) && existsSync(target) && statSync(target).isFile()) unlinkSync(target);
}
for (const file of files) {
  const target = join(out, file);
  mkdirSync(dirname(target), {recursive: true});
  copyFileSync(join(root, file), target, constants.COPYFILE_FICLONE);
}
writeFileSync(manifest, JSON.stringify([...files].sort()) + '\n');
console.log('Built ' + files.size + ' files in dist, including ' + pages + ' HTML pages. Verified ' + refs + ' local references.');
console.log('Catalog: ' + photos.length + ' Photo, ' + editorialPages + ' Editorial pages, ' + films + ' Commercial films.');
