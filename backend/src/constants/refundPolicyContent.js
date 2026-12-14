/** Refund policy text (markdown-lite, same format as the other policies). One per audience. */

const CUSTOMER = `## When you get a refund
You are refunded in these situations:
- **You cancel before a worker accepts.** There is no cancellation charge — see the Cancellation Policy.
- **No worker accepts in time.** The booking closes automatically as "No worker found".
- **The worker does not arrive** or the service is not delivered, and you report it to us.
- **You were charged incorrectly** (for example a wrong amount, or a charge for work that was not done).
- **A dispute you raise is upheld** after our team reviews it.

## How refunds are paid
- **Wallet money:** any amount you paid from your wallet is returned to your wallet **immediately and automatically** when a booking is cancelled or no worker is found. You do not need to ask.
- **Online payments (UPI, cards, net banking):** our team refunds the amount to your **original payment method**, usually within **5–7 working days** after the refund is approved.
- **Cash bookings:** nothing is paid online, so there is nothing to refund. If a worker asks for more than the amount shown in your booking, report it and we will look into it.

## Payment failed but money was deducted
If a payment fails but the money leaves your account, the bank normally reverses it on its own in **3–5 working days**. If it has not come back after that, email our support team with your booking ID and the transaction reference and we will trace it.

## Raising a dispute
If you are not happy with a service, raise it from **Support & issues** in the app.
- Choose the booking, give the issue a short title and describe what went wrong.
- Do this as soon as possible after the job — ideally within **24 hours of completion** — so we can review it properly.
- Our team reviews every dispute. You can follow its status in the app: **Open → In progress → Resolved or Closed**, with remarks from our team.
- If your dispute is upheld, we refund the amount that applies (in full or in part) to the original payment method or to your wallet, and tell you which.

## What is not refunded
- Work that was completed as booked and confirmed with the completion OTP, unless a dispute is upheld.
- Extra time you agreed with the worker and that was worked.
- Referral or bonus credits already used on a booking, unless the booking itself is refunded.

## Taking longer than expected?
If an approved refund has not reached you within 7 working days, contact support with your booking ID and we will follow up.`

const CONTRACTOR = `## When you get a refund
As a contractor you are refunded in these situations:
- **You cancel before any worker accepts.** There is no cancellation charge — see the Cancellation Policy.
- **No worker accepts in time.** The booking closes automatically as "No worker found".
- **Workers do not arrive** or part of the work is not delivered, and you report it to us.
- **You were charged incorrectly**, or a dispute you raise is upheld after review.

## You only pay for work that was completed
For bookings with several workers, your bill covers **only the workers who completed their work**.
- If some workers did not complete, the amount for those workers is **deducted** from your bill.
- Your invoice shows this clearly: the booked amount, the deduction for workers who did not complete, any extra time, then the final amount.
- Platform fee and taxes are adjusted to match the final amount, so you are not charged for work that was not done.

## How refunds are paid
- **Wallet money:** any amount you paid from your wallet is returned to your wallet **immediately and automatically** when a booking is cancelled or no worker is found.
- **Online payments:** our team refunds the amount to your **original payment method**, usually within **5–7 working days** after the refund is approved.
- **Cash bookings:** nothing is paid online, so there is nothing to refund.

## Payment failed but money was deducted
The bank normally reverses a failed payment on its own in **3–5 working days**. If it has not come back after that, email support with your booking ID and the transaction reference.

## Raising a dispute
Use **Support & issues** in the app to raise a dispute against a booking.
- Describe what went wrong — for example a worker who did not arrive, incomplete work or a wrong amount.
- Raise it as soon as possible, ideally within **24 hours of completion**.
- Track the status in the app: **Open → In progress → Resolved or Closed**, with remarks from our team.
- If the dispute is upheld, we refund the amount that applies to the original payment method or your wallet.

## What is not refunded
- Work completed and confirmed with the completion OTP, unless a dispute is upheld.
- Extra time you added for a worker and that was worked.
- Referral or bonus credits already used on a booking, unless the booking itself is refunded.`

const LABOUR = `## Daily subscription refund
Your daily subscription lets you receive job offers during the operating hours shown in the app.
- **Zero offers, automatic refund.** If you receive **no booking and no job offer** at all in the day, the full amount of your **1-day plan is refunded automatically** to your wallet after the operating window closes (the closing time is shown in the app).
- **If you receive any booking or any offer**, the day's subscription is **not refunded**, even if you did not accept the job.
- **Multi-day plans** are not refunded automatically each day. You can ask support to review a refund, and our team will approve or reject it.
- If a refund is rejected, the reason is shown in the app.

## Where refunds go
All refunds to you are credited to your **wallet**. They count towards your withdrawable balance. If you have unpaid cash-job dues, those are adjusted first and the rest is available to withdraw.

## Withdrawals
- You can withdraw your earnings from the wallet. Each request is reviewed by our team.
- If a withdrawal request is **rejected**, the full amount is **returned to your wallet** right away.
- If a payout fails because of incorrect bank details, the amount is returned to your wallet so you can request it again with the correct details.

## Wallet recharges
- Recharge balance is used for platform fees and is not withdrawable unless the app says so.
- If a recharge payment fails but money is deducted, the bank normally reverses it within **3–5 working days**. If not, contact support with the transaction reference.

## Incorrect deductions or earnings
If a fee, penalty or commission was wrongly deducted, or a job's earning is wrong, raise it from **Support & issues** in the app with the booking details. If our review finds the deduction was wrong, the amount is credited back to your wallet.

## Customer disputes
If a customer disputes a job, our team reviews it fairly using the booking record, OTP confirmations and photos. You will be informed of the outcome. A refund to the customer after a dispute is upheld may affect the earning for that job.

## Raising an issue
Use **Support & issues** in the app. You can follow the status there: **Open → In progress → Resolved or Closed**, with remarks from our team.`

export const REFUND_POLICY_CONTENT = {
  customer: CUSTOMER,
  contractor: CONTRACTOR,
  labour: LABOUR,
}
