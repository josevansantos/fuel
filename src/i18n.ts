// The simulator UI keeps its i18n keys (editor.*) from dinamos; Fuel ships
// only Portuguese, bundled so nothing is fetched at runtime.
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import editor from './locales/pt/editor.json';

void i18n.use(initReactI18next).init({
  lng: 'pt',
  fallbackLng: 'pt',
  resources: { pt: { translation: { editor } } },
  interpolation: { escapeValue: false },
  returnNull: false,
});

export default i18n;
