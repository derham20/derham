import "i18next";
import type en from "./locales/en.json";

// Keys are checked against the English file: a missing or misspelt key fails tsc.
declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "translation";
    resources: { translation: typeof en };
  }
}
