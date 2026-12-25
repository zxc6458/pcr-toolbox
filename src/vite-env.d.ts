/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_EMBED?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
