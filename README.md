# On-Call Log

Live at **https://icu-reg.github.io/** (Overtime Claims: **https://icu-reg.github.io/overtime/**).

A small iPhone-friendly web app for logging calls while on call and producing a PDF to send in to work.

- **Start on-call / End on-call** marks each on-call period.
- **Log a call** records the patient URN and initials, start time, minutes spent, remote vs went-in recall, and who called, on a single screen with one-tap buttons. A banner shows whether the call will be paid.
- **Create recall form (PDF)** fills in the Alfred Health *Recall Claim Form* (or the Monash Health *Recall Form (without return to Hospital)* — choose in My details) for an on-call period or a date range, and opens the iPhone share sheet so it can be emailed.
- **One paid call per hour:** a remote call is paid only if it starts at least 60 minutes after the previous paid call (19:15 paid, 20:14 not paid, 20:15 paid). By default only paid calls go on the form; My details has an option to include all calls.
- **Pay estimate:** pick a registrar year level and each on-call period shows estimated pay: remote recalls (paid calls x minimum 1 hour x overtime multiplier), physical recalls (minimum 3 hours; first 2 at 1.5x, then 2x) and the on-call allowance (2.5% of the weekly rate per on-call period, 3.5% on public holidays, one per day on call (24-hour blocks) unless edited). The hourly rate is the weekly rate / 43. Rates are in `app.js` (`WEEKLY`), from the AMA Victoria Doctors in Training Agreement 2022-2026 as at 1 March 2025.
- **Signature:** sign once in My details and it is placed on every form.
- Works offline once installed. All data stays on the phone; nothing is uploaded.

## Installing on an iPhone

1. Open the site in **Safari**.
2. Tap the **Share** button, then **Add to Home Screen**.
3. Open it from the Home Screen icon from then on.

Fill in **My details** once; those details are printed at the top of every PDF.

## Hosting

The app is plain static files (no build step). To publish with GitHub Pages:
repository **Settings → Pages → Deploy from a branch**, choose the branch and `/ (root)`.

## Files

| File | Purpose |
| --- | --- |
| `index.html`, `styles.css`, `app.js` | The app |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline support and Home Screen install |
| `vendor/` | jsPDF and jsPDF-AutoTable (PDF) and qrcode-generator (share code), all MIT |

---

# Overtime Claims (`/overtime/`)

Live at **https://icu-reg.github.io/overtime/**. A second app for logging unrostered overtime and emailing the Alfred Health *Unrostered Overtime Claim Form*.

- **First open:** opened in a browser, it first shows step-by-step instructions to add it to the Home Screen (on iPhone the Home Screen app keeps its own storage, so setting up in Safari first would mean doing it twice). It can be skipped.
- **Set up once:** where you work (Bayside Health - Alfred for now, with a link to email a suggestion for other hospitals), name, employee number (optional, from the payslip), level with its payslip pay code (Intern HM11, HMO 2–3 HM12–13, Registrar 1–6+ HM25–30) and a finger-drawn signature, then a "Setup complete" page.
- **Start screen:** just two centred buttons, "Log overtime" and "Create overtime claim form" (plus the deadline note and days ready to send when there are any).
- **Log overtime:** which day (today, yesterday, day before or pick a date) → rostered finish (8:30am, 12pm, 1pm, 5pm, 5:30pm, 6pm, 9:30pm, any time entered manually before, or Manual) → actual finish (15/30/45/60 mins late, or Manual) → reasons (the six numbered reasons from the form; tap all that apply, e.g. "1, 2" goes in the Reason # column). The expected pay is then shown: the first 2 hours of each day at 150%, the rest at 200%, using the AMA Victoria Doctors in Training Agreement 2022–2026 rates as at 1 March 2025 plus the 6% increase under the October 2026 MOU (hourly = weekly rate ÷ 38 for interns/HMOs, ÷ 43 for registrars).
- **Teaching time (registrars only):** for registrar levels, after "Log overtime" you choose Late finish, Teaching time cancelled, or Couldn't attend teaching (clinical load).
  - Cancelled: "Did you have to do clinical work during that teaching time instead?" (yes = overtime now, 150%/200%), then "Was the teaching rescheduled?" (no = a separate "teaching not provided" claim at 100%, held 4 weeks). Rescheduled with no clinical work is not eligible.
  - Couldn't attend: always overtime now, then the same reschedule question. After the teaching details it asks "Could you attend any of the teaching?"; if yes, you enter the part(s) you were working and only those are claimed (one form row each).
  - Details: teaching planned start (typed) and finish (30 mins, 1, 2 or 3 hours later, or typed), which teaching (Grand Rounds, Unit Teaching, Radiology Meeting, or Other), and the clinical reason only when there is overtime to claim. Teaching claims go on the form as reason 6 with an explanation in "Please specify".
  - After 4 weeks a banner asks whether the teaching was rescheduled; if not, the 100% claim joins the next form.
- **Rates:** weekdays and Saturdays 150% for the first 2 hours then 200%; Sundays 200%; Victorian public holidays (2026-27 list built in, adjustable per entry) 250%; teaching not provided 100%.
- **Pay periods and deadlines:** fortnights anchored on 16-29 Nov 2026; claims are due 9am on the Monday after the period ends. The start screen shows when waiting days are due, or that they are overdue; sending overdue days asks for a reason for late submission, which goes in the email. Claims shows this and last pay period's totals.
- **Sent forms:** each sent (or saved and marked claimed) form is kept in Claims, grouped as it was sent, and can be viewed or saved as a PDF again (rebuilt from the saved days and current details).
- **Paid tracking:** each sent form can be marked as paid. A form not marked paid 3 weeks after sending shows "Not paid yet?" and a reminder on the start screen to check the payslip.
- **Feedback:** My details has a "Suggest a change or report a problem" email link.
- **Ready to send:** the landing page lists the days not yet sent (tap one to edit); a just-logged day can be undone, and logging a second time on the same date shows a warning.
- **Create & send overtime claim form:** first asks which unit you were working in (free text, remembered for next time; goes in the form's Department box), all unsent days go on the real form (`overtime/form/unrostered-overtime-claim.pdf`, a blank copy), 6 rows per page. Then choose **Email direct to MWU** (1 copy the address, shown in full, 2 open email with the form attached, 3 paste the address into To, 4 send) or **Save form to send later** (Save to Files on iPhone; it then asks whether to mark those days as claimed). The email reads "Hello MWU - please see the attached overtime form, Many thanks, [name]", and the PDF is named like a subject line because Gmail uses the file name as the subject.
