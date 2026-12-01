import type { EnhanceAppContext, Theme } from 'vitepress';
import DefaultTheme from 'vitepress/theme';

import Example from './Example.vue';
import LangError from './LangError.vue';
import LangToggle from './LangToggle.vue';

import './custom.css';
import Layout from './Layout.vue';

const LANG_PARAM = 'lang';

function applyLangFromURL(): void {
  const lang = new URLSearchParams(window.location.search).get(LANG_PARAM);
  if (!lang) return;
  requestAnimationFrame(() => {
    document.querySelectorAll<HTMLLabelElement>('.vp-code-group .tabs label').forEach((label) => {
      if (label.textContent.trim().toLowerCase() === lang.toLowerCase()) label.click();
    });
  });
}

export default {
  extends: DefaultTheme,
  Layout: Layout,
  enhanceApp(ctx: EnhanceAppContext): void {
    ctx.app.component('Example', Example);
    ctx.app.component('LangToggle', LangToggle);
    ctx.app.component('LangError', LangError);

    if (typeof window === 'undefined') return;

    applyLangFromURL();
    window.addEventListener('vitepress:contentUpdated', applyLangFromURL);

    document.addEventListener(
      'click',
      (e): void => {
        //@ts-expect-error Property 'closest' does not exist on type 'EventTarget'.
        const label = e.target?.closest('.vp-code-group .tabs label');
        if (!label) return;
        const url = new URL(window.location.href);
        const lang = label.textContent.trim().toLowerCase();
        if (lang === 'javascript') {
          url.searchParams.delete(LANG_PARAM);
        } else {
          url.searchParams.set(LANG_PARAM, lang);
        }
        history.replaceState(null, '', url.toString());
      },
      true,
    );
  },
} satisfies Theme;
