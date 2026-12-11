import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type Lang = 'en' | 'ar';
const dict = {
  en: {
    toggle: 'ع',
    welcomeBack: 'Welcome back',
    loginSub: 'Log in to see your classes and payments.',
    coachLoginTitle: 'Coach login',
    coachLoginSub: 'Log in to manage your trainees, classes and payments.',
    username: 'Username', password: 'Password', newPassword: 'New password',
    usernamePh: 'Username', passwordPh: 'Password',
    logIn: 'Log in', loggingIn: 'Logging in…',
    forgot: 'Forgot your password? Ask coach Hasan for a reset link.',
    badCreds: 'Wrong username or password.',
    welcome: 'Welcome,',
    setupSub: 'Coach Hasan already set up your details. Just pick a username and password.',
    createAccount: 'Create account', creating: 'Creating…',
    setupNote: 'This setup link works once and expires after 24 hours. After setup you stay signed in on this phone.',
    forgotLater: 'Forgot your password later? Ask coach Hasan for a reset link.',
    resetTitle: 'Set a new password', resetSub: 'Choose a new password for your account. Your old one stops working.',
    savePassword: 'Save password',
    usernameTaken: 'That username is taken. Try another.',
    usernameInvalid: 'Use 3 to 30 letters, numbers, dots, dashes or underscores.',
    passwordShort: 'Use at least 8 characters.',
    generic: 'Something went wrong. Try again.',
    expiredTitle: 'This link has expired',
    expiredSub: 'Setup links work once and last 24 hours. Ask coach Hasan for a new one.',
    whatsapp: 'Message coach Hasan on WhatsApp',
    haveAccount: 'Already have an account? Log in',
    loading: 'Loading…',
    comingCoach: 'Signed in as coach. The Schedule is built in the next slice.',
    comingClient: 'Signed in. Your Home is built in a later slice.',
    logOut: 'Log out',
  },
  ar: {
    toggle: 'EN',
    welcomeBack: 'أهلاً بعودتك',
    loginSub: 'سجّل الدخول لمتابعة حصصك ومدفوعاتك.',
    coachLoginTitle: 'دخول المدرب',
    coachLoginSub: 'سجّل الدخول لإدارة المتدربين والحصص والمدفوعات.',
    username: 'اسم المستخدم', password: 'كلمة المرور', newPassword: 'كلمة مرور جديدة',
    usernamePh: 'اسم المستخدم', passwordPh: 'كلمة المرور',
    logIn: 'تسجيل الدخول', loggingIn: 'جارٍ الدخول…',
    forgot: 'نسيت كلمة المرور؟ اطلب من المدرب حسن رابط إعادة تعيين.',
    badCreds: 'اسم المستخدم أو كلمة المرور غير صحيحة.',
    welcome: 'أهلاً،',
    setupSub: 'قام المدرب حسن بتسجيل بياناتك، الرجاء اختيار اسم مستخدم وكلمة مرور.',
    createAccount: 'إنشاء الحساب', creating: 'جارٍ الإنشاء…',
    setupNote: 'رابط الإعداد يعمل مرة واحدة وينتهي بعد 24 ساعة. بعد الإعداد تبقى مسجّلاً على هذا الهاتف.',
    forgotLater: 'نسيت كلمة المرور لاحقاً؟ اطلب من المدرب حسن رابط إعادة التعيين.',
    resetTitle: 'تعيين كلمة مرور جديدة', resetSub: 'اختر كلمة مرور جديدة لحسابك. تتوقف القديمة عن العمل.',
    savePassword: 'حفظ كلمة المرور',
    usernameTaken: 'اسم المستخدم مأخوذ. جرّب اسماً آخر.',
    usernameInvalid: 'استخدم من 3 إلى 30 حرفاً أو رقماً أو نقطة أو شرطة.',
    passwordShort: 'استخدم 8 أحرف على الأقل.',
    generic: 'حدث خطأ. حاول مرة أخرى.',
    expiredTitle: 'انتهت صلاحية الرابط',
    expiredSub: 'رابط الإعداد يعمل مرة واحدة ولمدة 24 ساعة. اطلب من المدرب حسن رابطاً جديداً.',
    whatsapp: 'راسل المدرب حسن على واتساب',
    haveAccount: 'لديك حساب؟ سجّل الدخول',
    loading: 'جارٍ التحميل…',
    comingCoach: 'تم الدخول كمدرب. الجدول يُبنى في المرحلة التالية.',
    comingClient: 'تم الدخول. الصفحة الرئيسية تُبنى في مرحلة لاحقة.',
    logOut: 'تسجيل الخروج',
  },
} as const;
export type Key = keyof typeof dict.en;

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void; t: (k: Key) => string }>(null as any);
export function I18n({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const s = localStorage.getItem('lang');
    return s === 'en' || s === 'ar' ? s : 'ar';
  });
  const setLang = (l: Lang) => { localStorage.setItem('lang', l); setLangState(l); };
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);
  return <Ctx.Provider value={{ lang, setLang, t: (k) => dict[lang][k] }}>{children}</Ctx.Provider>;
}
export const useI18n = () => useContext(Ctx);
