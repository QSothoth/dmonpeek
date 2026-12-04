// Chrome's display language is independent of Drive's page language.
const chinese = /^zh(?:-|_|$)/i.test(chrome.i18n.getUILanguage());

export function ui(en, zh) {
  return chinese ? zh : en;
}
