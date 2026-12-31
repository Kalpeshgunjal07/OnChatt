const STRINGS = {
  en: {
    chats: 'Chats',
    explore: 'Explore',
    notifications: 'Notifications',
    community: 'Community',
    profile: 'Profile',
    saved: 'Saved',
    settings: 'Settings',
    follow: 'Follow',
    following: 'Following',
    send_to_chat: 'Send to chat',
    sent: 'Sent',
  },
  hi: {
    chats: 'चैट्स',
    explore: 'एक्सप्लोर',
    notifications: 'सूचनाएं',
    community: 'समुदाय',
    profile: 'प्रोफ़ाइल',
    saved: 'सहेजे गए',
    settings: 'सेटिंग्स',
    follow: 'फ़ॉलो करें',
    following: 'फ़ॉलोइंग',
    send_to_chat: 'चैट में भेजें',
    sent: 'भेजा गया',
  },
  mr: {
    chats: 'चॅट्स',
    explore: 'एक्सप्लोर',
    notifications: 'सूचना',
    community: 'समुदाय',
    profile: 'प्रोफाइल',
    saved: 'जतन केलेले',
    settings: 'सेटिंग्ज',
    follow: 'फॉलो करा',
    following: 'फॉलोइंग',
    send_to_chat: 'चॅटमध्ये पाठवा',
    sent: 'पाठवले',
  },
};

let _lang = 'en';

export function setLanguage(lang) {
  if (STRINGS[lang]) _lang = lang;
}

export function getLanguage() {
  return _lang;
}

export function t(key) {
  return STRINGS[_lang]?.[key] || STRINGS.en[key] || key;
}
