import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'IPD ITS AutoWriter',
    description: 'Asisten otomasi pengisian kuesioner IPM dan IPD SIAKAD ITS.',
    permissions: ['sidePanel', 'storage', 'tabs'],
    host_permissions: ['https://akademik.its.ac.id/*'],
    side_panel: {
      default_path: 'sidepanel.html',
    },
    action: {
      default_title: 'IPD ITS AutoWriter',
    },
    icons: {
      16: 'icons/16.png',
      32: 'icons/32.png',
      48: 'icons/48.png',
      128: 'icons/128.png',
    },
  },
});
