import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://brentryan.com',
  output: 'static',
  build: { inlineStylesheets: 'always' },
  // The dev toolbar sits on top of the prompt at the bottom of the screen.
  devToolbar: { enabled: false },
});
