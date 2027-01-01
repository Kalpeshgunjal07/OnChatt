import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FONTS } from '../theme/fonts';

export function AuthScreen({ apiUrl, theme, onAuthenticated }) {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submit = async () => {
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'register' && name.trim().length < 1) {
        throw new Error('Enter your name');
      }
      if (!otpSent) {
        if (!email.trim()) throw new Error('Enter your email address');
        if (mode === 'register' && phone.trim().length < 7) {
          throw new Error('Enter your mobile number');
        }
        const payload = mode === 'register'
          ? { name: name.trim(), email: email.trim(), phone: phone.trim(), purpose: 'signup' }
          : { email: email.trim(), purpose: 'login' };
        const response = await fetch(`${apiUrl}/api/auth/email/request`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await response.json();
        if (!response.ok) {
          if (response.status === 503) {
            throw new Error('Email verification is temporarily unavailable');
          }
          throw new Error(data.detail || 'Could not send verification code');
        }
        setOtpSent(true);
        if (typeof data.dev_code === 'string') setCode(data.dev_code);
        setError('');
        return;
      }
      if (!/^\d{6}$/.test(code)) throw new Error('Enter the 6-digit code');
      const response = await fetch(`${apiUrl}/api/auth/email/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), code }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || 'Authentication failed');
      onAuthenticated(data);
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.canvas }]}>
      <KeyboardAvoidingView
        style={styles.screen}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.brandMark}>
            <View style={[styles.brandBubble, { backgroundColor: theme.accent || '#1D9BF0' }]}>
              <Text style={styles.brandLetter}>OC</Text>
            </View>
            <Text style={[styles.brandName, { color: theme.ink }]}>OnChatt</Text>
          </View>

          <View style={styles.copy}>
            <Text style={[styles.title, { color: theme.ink }]}>
              {mode === 'register' ? 'Create your account' : 'Welcome back'}
            </Text>
            <Text style={[styles.subtitle, { color: theme.muted }]}>
              {mode === 'register'
                ? 'Join your friends and communities'
                : 'Sign in to continue'}
            </Text>
          </View>

          <View style={styles.form}>
            {mode === 'register' && (
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Full name"
                placeholderTextColor={theme.muted}
                autoCapitalize="words"
                style={[styles.input, { color: theme.ink, borderColor: theme.line, backgroundColor: theme.surface }]}
                caretHidden={false}
                caretColor={theme.accent}
                selectionColor={theme.accentSoft}
              />
            )}
            <TextInput
              value={email}
              onChangeText={(value) => {
                setEmail(value);
                setOtpSent(false);
                setCode('');
              }}
              placeholder="Email address"
              placeholderTextColor={theme.muted}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              style={[styles.input, { color: theme.ink, borderColor: theme.accent, backgroundColor: theme.surface }]}
              caretHidden={false}
              caretColor={theme.accent}
              selectionColor={theme.accentSoft}
            />
            {mode === 'register' && (
              <View style={[styles.phoneInput, { borderColor: theme.line, backgroundColor: theme.surface }]}>
                <Text style={[styles.countryCode, { color: theme.ink }]}>+91</Text>
                <TextInput
                  value={phone}
                  onChangeText={setPhone}
                  placeholder="Mobile number"
                  placeholderTextColor={theme.muted}
                  keyboardType="phone-pad"
                  style={[styles.phoneField, { color: theme.ink }]}
                  caretHidden={false}
                  caretColor={theme.accent}
                  selectionColor={theme.accentSoft}
                />
              </View>
            )}
            {otpSent && (
              <TextInput
                value={code}
                onChangeText={(value) => setCode(value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6-digit email code"
                placeholderTextColor={theme.muted}
                keyboardType="number-pad"
                style={[styles.input, { color: theme.ink, borderColor: theme.line, backgroundColor: theme.surface }]}
                caretHidden={false}
                caretColor={theme.accent}
                selectionColor={theme.accentSoft}
              />
            )}

            {!!error && (
              <View style={styles.errorRow}>
                <Ionicons name="alert-circle" size={16} color="#F4212E" />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}

            <Pressable
              onPress={submit}
              disabled={submitting}
              style={({ pressed }) => [
                styles.primaryButton,
                { backgroundColor: theme.accent, opacity: submitting || pressed ? 0.75 : 1 },
              ]}
            >
              {submitting
                ? <ActivityIndicator color="#FFFFFF" />
                : (
                  <Text style={styles.primaryButtonText}>
                    {otpSent
                      ? 'Verify and continue'
                      : mode === 'register'
                        ? 'Send verification code'
                        : 'Send login code'}
                  </Text>
                )}
            </Pressable>

            <Pressable
              onPress={() =>
                onAuthenticated({
                  access_token: 'offline-preview',
                  user: {
                    id: 'kalpesh',
                    name: 'Kalpesh Singh',
                    handle: '@kalpesh',
                    avatar: 'KS',
                    role: 'Creator',
                    verified: true,
                    color: '#1D9BF0',
                  },
                })
              }
              style={({ pressed }) => [
                styles.googleButton,
                {
                  marginTop: 12,
                  borderColor: theme.lineStrong || theme.line,
                  backgroundColor: theme.surface,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
            >
              <Ionicons name="phone-portrait-outline" size={18} color={theme.ink} />
              <Text style={[styles.googleButtonText, { color: theme.ink }]}>
                Continue Offline (Preview UI)
              </Text>
            </Pressable>

          </View>

          <Pressable
            onPress={() => {
              setMode((current) => (current === 'login' ? 'register' : 'login'));
              setError('');
              setOtpSent(false);
              setCode('');
            }}
            style={styles.switchRow}
          >
            <Text style={[styles.switchText, { color: theme.muted }]}>
              {mode === 'login' ? 'New to OnChatt? ' : 'Already have an account? '}
            </Text>
            <Text style={[styles.switchAction, { color: theme.accent }]}>
              {mode === 'login' ? 'Sign up' : 'Log in'}
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 32 },
  brandMark: { alignItems: 'center', marginBottom: 28 },
  brandBubble: { width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  brandLetter: { color: '#FFFFFF', fontSize: 15, letterSpacing: -0.4, fontFamily: FONTS.displayExtrabold },
  brandName: { marginTop: 10, fontSize: 22, fontFamily: FONTS.displayExtrabold },
  copy: { marginBottom: 22 },
  title: { fontSize: 28, fontFamily: FONTS.displayExtrabold, letterSpacing: -0.5 },
  subtitle: { marginTop: 6, fontSize: 15, fontFamily: FONTS.regular },
  form: { width: '100%' },
  input: {
    height: 54,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 16,
    marginBottom: 12,
    fontFamily: FONTS.regular,
  },
  phoneInput: {
    height: 54,
    borderWidth: 1,
    borderRadius: 16,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  countryCode: {
    height: 54,
    paddingHorizontal: 14,
    borderRightWidth: 1,
    borderRightColor: '#E6E8E7',
    textAlignVertical: 'center',
    fontFamily: FONTS.semibold,
  },
  phoneField: { flex: 1, height: 54, paddingHorizontal: 12, fontFamily: FONTS.regular },
  errorRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  errorText: { flex: 1, marginLeft: 7, color: '#F4212E', fontFamily: FONTS.medium, fontSize: 13 },
  primaryButton: {
    height: 54,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 16, fontFamily: FONTS.bold },
  dividerRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 18 },
  divider: { flex: 1, height: 1 },
  dividerText: { marginHorizontal: 12, fontSize: 13, fontFamily: FONTS.medium },
  googleButton: {
    height: 54,
    borderWidth: 1,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleButtonText: { marginLeft: 10, fontSize: 16, fontFamily: FONTS.semibold },
  switchRow: { marginTop: 24, alignItems: 'center', justifyContent: 'center', flexDirection: 'row' },
  switchText: { fontSize: 14, fontFamily: FONTS.regular },
  switchAction: { fontSize: 14, fontFamily: FONTS.bold },
});
