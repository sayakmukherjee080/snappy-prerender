import testcaseConfig from '../testcase/react/snappy.config.js';

/**
 * Prerender configuration for the hosted after build. It runs the React testcase from
 * testcase/react so the demo verifies hydration and emits real route metadata, sitemap and
 * llms.txt files under /after/.
 */
export default {
  ...testcaseConfig,
  sourceDir: 'site/after',
  base: '/after/',
  notFoundRoute: '/404',
  crawl: false,
  verify: true,
  audit: false,
  sitemap: true,
  llmsTxt: true,
  preloadManifest: true,
  ogTags: true,
  ogImages: {
    style: {
      background: '#1e1e1e',
      foreground: '#d4d4d4',
      muted: '#a3a3a3',
      accent: '#7ee787',
      fontFamily: '"JetBrains Mono", "Cascadia Code", SFMono-Regular, Consolas, monospace',
      logo: '../assets/snappy-logo.png',
    },
  },
  metadata: {
    ...testcaseConfig.metadata,
    siteUrl: process.env.DEMO_ORIGIN ?? 'https://snappy-demo.example',
  },
};
