import {copyFileSync,cpSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
export function prepareMarkdown(root) {
 const vendor=join(root,'../drill/web/vendor');mkdirSync(vendor,{recursive:true});
 for(const [source,name] of [
  ['markdown-it/dist/browser/markdown-it.umd.min.js','markdown-it.min.js'],['markdown-it/LICENSE','markdown-it.LICENSE'],
  ['katex/dist/katex.min.js','katex.min.js'],['katex/dist/contrib/auto-render.min.js','auto-render.min.js'],
  ['katex/dist/katex.min.css','katex.min.css'],['katex/LICENSE','katex.LICENSE']
 ])copyFileSync(join(root,'node_modules',source),join(vendor,name));
 cpSync(join(root,'node_modules/katex/dist/fonts'),join(vendor,'fonts'),{recursive:true});
}
