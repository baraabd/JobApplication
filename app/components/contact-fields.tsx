'use client';

import { useState } from 'react';
import { ChevronDown, Phone } from 'lucide-react';
import { z } from 'zod';
import {
  inferPhoneCountry, normalizePhone, normalizePhoneDigits, phoneCallingCode, phoneCountries,
  phoneCountryFlag, phoneCountryLabel, phoneInputFromStored,
} from '@/lib/phone';

export type ContactDraft = { phone: string; phoneCountry: string; email: string };
const emailSchema = z.string().trim().max(254).pipe(z.union([z.literal(''), z.string().email()]));

export function contactProblem(contact: ContactDraft): string {
  if (!contact.phone.trim()) return 'أضف رقم هاتف يمكن للإدارة التواصل معك من خلاله.';
  if (!normalizePhone(contact.phone, contact.phoneCountry)) return 'راجع رقم الهاتف ومفتاح الدولة. أدخل رقمًا كاملًا وصحيحًا.';
  if (!emailSchema.safeParse(contact.email).success) return 'راجع صيغة البريد الإلكتروني أو اتركه فارغًا؛ فهو اختياري.';
  return '';
}

export function normalizedContact(contact: ContactDraft): ContactDraft | null {
  const parsed = normalizePhone(contact.phone, contact.phoneCountry);
  if (!parsed || contactProblem(contact)) return null;
  return { phone: parsed.phone, phoneCountry: parsed.country, email: contact.email.trim() };
}

export function ContactFields({ value, onChange, disabled = false, id, countrySource }: {
  value: ContactDraft;
  onChange: (next: ContactDraft) => void;
  disabled?: boolean;
  id: string;
  countrySource?: 'network' | 'default' | null;
}) {
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [emailTouched, setEmailTouched] = useState(false);
  const parsed = normalizePhone(value.phone, value.phoneCountry);
  const phoneError = phoneTouched && !parsed;
  const emailError = emailTouched && !emailSchema.safeParse(value.email).success;

  function changePhone(input: string) {
    // Western digits keep groups in dialing order inside this RTL page.
    input = normalizePhoneDigits(input);
    const country = inferPhoneCountry(input);
    onChange(country
      ? { ...value, phoneCountry: country, phone: phoneInputFromStored(input, country) }
      : { ...value, phone: input });
  }

  return <fieldset className="af-contact-fields" disabled={disabled}>
    <legend className="sr-only">بيانات التواصل مع المرشح</legend>
    <div className="af-contact-grid">
      <div className="af-contact-field">
        <label htmlFor={id + '-country'}>الدولة ومفتاح الاتصال</label>
        <div className="af-country-select">
          <select id={id + '-country'} value={value.phoneCountry} onChange={event => onChange({ ...value, phoneCountry: event.target.value })} aria-describedby={id + '-country-hint'}>
            {phoneCountries.map(country => <option key={country} value={country}>{phoneCountryFlag(country)} {phoneCountryLabel(country)} (+{phoneCallingCode(country)})</option>)}
          </select>
          <ChevronDown size={17} aria-hidden="true" />
        </div>
        <p className="af-contact-hint" id={id + '-country-hint'}>{countrySource === 'network' ? 'اختيرت الدولة تلقائيًا. يمكنك تغييرها إلى دولة رقمك.' : 'يتغير مفتاح الاتصال تلقائيًا عند تغيير الدولة.'}</p>
      </div>
      <div className="af-contact-field">
        <label htmlFor={id + '-phone'}>رقم الهاتف <span>مطلوب</span></label>
        <div className={'af-phone-input' + (phoneError ? ' invalid' : '')} dir="ltr">
          <span className="af-calling-code" aria-hidden="true"><span>{phoneCountryFlag(value.phoneCountry)}</span> +{phoneCallingCode(value.phoneCountry)}</span>
          <input id={id + '-phone'} type="tel" inputMode="tel" autoComplete="tel-national" value={value.phone} onChange={event => changePhone(event.target.value)} onBlur={() => setPhoneTouched(true)} required maxLength={50} aria-invalid={phoneError || undefined} aria-describedby={id + '-phone-hint'} placeholder={value.phoneCountry === 'SY' ? '9xx xxx xxx' : 'رقم الهاتف'} dir="ltr" />
        </div>
        <p className={'af-contact-hint' + (phoneError ? ' error' : '')} id={id + '-phone-hint'}>{phoneError ? 'أدخل رقمًا صحيحًا وتأكد من اختيار دولة الرقم.' : 'للتواصل معك لاحقًا. يمكنك أيضًا لصق رقم دولي كامل.'}</p>
      </div>
      <div className="af-contact-field">
        <label htmlFor={id + '-email'}>البريد الإلكتروني <span>اختياري</span></label>
        <input id={id + '-email'} className={emailError ? 'invalid' : undefined} type="email" autoComplete="email" value={value.email} onChange={event => onChange({ ...value, email: event.target.value })} onBlur={() => setEmailTouched(true)} maxLength={254} dir="ltr" aria-invalid={emailError || undefined} aria-describedby={id + '-email-hint'} placeholder="name@example.com" />
        <p className={'af-contact-hint' + (emailError ? ' error' : '')} id={id + '-email-hint'}>{emailError ? 'راجع صيغة البريد أو اتركه فارغًا.' : 'يمكنك إكمال الطلب دون إضافة بريد إلكتروني.'}</p>
      </div>
    </div>
    {parsed && <p className="af-contact-preview"><Phone size={16} aria-hidden="true" /><span>رقم التواصل:</span><bdi dir="ltr">{parsed.phone}</bdi></p>}
  </fieldset>;
}
