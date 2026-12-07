# Applicant phone contact

The applicant supplies a required phone number and an optional contact email outside the timed questionnaire. ChatGPT/Sites authentication still identifies the applicant and supplies their name. A blank contact email stays blank even when the sign-in account has an email address.

## Country and number input

- The first authenticated assessment GET suggests a country using `request.cf.country` when the edge supplies a supported ISO country. Otherwise the default is Syria (`SY`, `+963`). Arbitrary caller headers are not used. The candidate can change this suggestion.
- Country selection updates the displayed flag and calling code. Pasting a recognized international number updates the selector; the number is shown without a duplicated dialing prefix. No GPS permission or third-party location request is used, and no IP address is stored for this feature.
- `lib/phone.ts` uses pinned `libphonenumber-js/max` metadata on browser and server. It accepts national or international numbers, `00` international prefixes, standard separators, and Arabic/Persian/fullwidth digits. It rejects embedded prose, extensions, invalid numbers and country/number disagreement.
- The canonical stored value is E.164 in `phone_e164`, with an ISO country in `phone_country`. This checks the number format; it does not verify ownership, reachability, or WhatsApp availability.

## Persistence and review

New applications require phone/country on creation. The final draft review allows phone and optional email corrections through the existing serialized optimistic-version save queue. Final submission waits for the saved contact to match the reviewed values, and the server independently requires a valid saved phone.

Migration `0003_purple_fat_cobra.sql` adds only nullable contact columns. Existing submitted records, grades, receipt IDs and contact emails are retained; missing historical numbers show an explicit label. Legacy drafts must add a phone before final submission. Submitted records remain immutable.

Only authorized reviewers can list/search/view applicant contacts. The admin inbox supports phone searches with international or national formatting and Arabic digit input. A `tel:` link opens the reviewer's calling application only when clicked. No automatic call, SMS, WhatsApp message or applicant email is sent.

The existing administrator email outbox still enqueues only on a new final submission. Its recipient/provider configuration is unchanged, and the notification does not depend on an applicant email. The notice still contains the name, receipt, timestamp and protected admin link.

## Verification

The complete automated suite passes 33 tests, covering format normalization, flags/country defaults, required phone and optional email, saved contact edits and stale versions, legacy records, protected admin phone search, and notification delivery with an empty applicant email. TypeScript passes. Browser QA also confirmed automatic country selection, invalid-contact blocking, creation with an empty email, correction during draft review, final submission, the protected admin call link, and search using Arabic digits. The 390px mobile fixture had matching 375px content/client widths on review and admin detail pages, without horizontal overflow. All browser records were synthetic and local; no production application or real outbound message was created.

## Implementation references

- [libphonenumber-js documentation](https://github.com/catamphetamine/libphonenumber-js#readme)
- [Cloudflare incoming request metadata](https://developers.cloudflare.com/workers/runtime-apis/request/#incomingrequestcfproperties)
