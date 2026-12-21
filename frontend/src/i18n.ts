import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import common from './locales/zh-CN/common.json';
import hub from './locales/zh-CN/hub.json';
import skills from './locales/zh-CN/skills.json';
import login from './locales/zh-CN/public.json';
void i18n.use(initReactI18next).init({
  lng: 'zh-CN',
  defaultNS: 'common',
  resources: { 'zh-CN': { common, hub, skills, public: login } },
  interpolation: { escapeValue: false },
});
export default i18n;
