# Vic Claims

Live at **https://icu-reg.github.io/overtime/**. The address without `/overtime/` used to be a separate app, On-Call Log; it now goes straight to Vic Claims, and records saved there carry over.

Plain static files, no build step, published with GitHub Pages from the branch root.

| File | Purpose |
| --- | --- |
| `overtime/` | The app: Overtime, Claims and Settings |
| `overtime/oncall/`, `app.js`, `styles.css` | The on-call section (its code sits at the root) |
| `index.html`, `sw.js` | Sends the old On-Call Log address to Vic Claims |
| `tools/practice.mjs` | Builds a one-file practice copy |
| `vendor/` | PDF and QR code libraries |

- **Timeline:** the on-call screen and each past on-call draw the calls against the clock (6 hours a row) with Paid and Unpaid written on them, the time each paid call covers, and when the next call would be paid. It uses the same `paidInfo` as the pay sums.
- **On-call allowance:** 2.5% of the weekly rate per 24 hours on call, 3.5% for each 24 hours that touches a Victorian public holiday (automatic, can be changed in Edit times).
- **Grampians Health:** one form (`overtime/form/grampians-claim.pdf`, filled in by `overtime/grampians.js`) for overtime, phone calls and recalls. Each pay period gets its own sheet. Pay fortnights run from 4–17 August 2025 (a week out from the Alfred's). The form has no travel box, so the km for each recall go in the email. Claims are due 9am on the Monday after, as at the Alfred. Claims go to its Ballarat medical workforce address, or one the person types in.
- **Royal Melbourne Hospital:** one form (`overtime/form/rmh-claim.pdf`, filled in by `overtime/rmh.js`) for overtime, recalls and, if they aren't in RosterOn, on-call days. Claims go to payroll and medical workforce by 9am on the Monday after the pay period, or to an address the person types in. Km go in the Comments box. Its pay fortnights match the Alfred's (`RMH_PERIOD_END` in `overtime/hospital.js`).
- **Austin Health:** one form (`overtime/form/austin-overtime.pdf`, filled in by `overtime/austin.js`) for overtime, recalls and phone calls. Its separate on-call form isn't used. Pay fortnights run from 7–20 December 2026 (a week out from the Alfred's), with claims due 9am on the Monday after. There's no set address, so each person types theirs in.
- **Patient details:** URNs and initials are cleared 4 weeks after the claim is marked as sent.

---

# Vic Claims (`/overtime/`)

Live at **https://icu-reg.github.io/overtime/**. For logging unrostered overtime and emailing the Alfred Health *Unrostered Overtime Claim Form*.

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
- **Feedback:** Settings has "Report a bug" and "Request a change", which end in an email.
- **Ready to send:** the landing page lists the days not yet sent (tap one to edit); a just-logged day can be undone, and logging a second time on the same date shows a warning.
- **Create & send overtime claim form:** first asks which unit you were working in (free text, remembered for next time; goes in the form's Department box), all unsent days go on the real form (`overtime/form/unrostered-overtime-claim.pdf`, a blank copy), 6 rows per page. Then choose **Email direct to MWU** (1 copy the address, shown in full, 2 open email with the form attached, 3 paste the address into To, 4 send) or **Save form to send later** (Save to Files on iPhone; it then asks whether to mark those days as claimed). The email reads "Hello MWU - please see the attached overtime form, Many thanks, [name]", and the PDF is named like a subject line because Gmail uses the file name as the subject.

## Stats page

`stats/` shows the anonymous GoatCounter totals, and is locked with a passcode. `stats/locked.js` is the scrambled page; `tools/lock-stats.mjs` makes it, or gets the original back. To leave a phone out of the counts, tap the title at the top of Vic Claims seven times. Never commit the passcode, a GoatCounter key or the unscrambled files.

## Vic Payslip (`payslip/`)

A separate Home Screen app: https://icu-reg.github.io/payslip/. Doctors enter a fortnight's hours and see an example payslip (gross pay only). `pay.js` does all the sums, with the agreement's clause numbers in the comments; `app.js` is the screens. Everything stays on the phone. When releasing, raise the number in `payslip/sw.js`. Public holidays are listed in `pay.js` as well as `overtime/hospital.js`: update both.
