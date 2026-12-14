/** Cancellation policy text (markdown-lite, same format as the other policies). One per audience. */

const CUSTOMER = `## Cancelling a booking
You can cancel a booking yourself from the app, free of charge, **until a worker accepts it**.
- Open **My Bookings** (or the booking's tracking page) and tap **Cancel booking**.
- Choose a reason. If none fits, pick **Other** and type your own reason.
- Your booking is cancelled straight away and the worker offer is withdrawn.

## When you cannot cancel
Once a worker has accepted your booking, it can no longer be cancelled from the app. This protects workers who have already reserved their time for you.
- This applies to every booking type, including instant and scheduled bookings.
- If something genuinely goes wrong after acceptance (for example the worker does not arrive), contact Support and we will help.

## Cancellation charges
**There is no cancellation charge.** Cancelling before a worker accepts costs nothing.

## Refunds
- Money you paid from your **wallet** is returned to your wallet immediately when you cancel.
- If you already paid **online**, our team will refund it to your original payment method, usually within 5–7 working days.
- Cash bookings: nothing has been paid, so there is nothing to refund.

## If we cancel or no worker is found
If no worker accepts in time, the booking closes automatically and any wallet amount is returned to you. You can book again at any time.

## Your cancellation reason
We ask for a reason every time you cancel. It helps us improve our service and is visible to our support team only.`

const CONTRACTOR = `## Cancelling a workforce booking
As a contractor you can cancel a booking from the app, free of charge, **until any worker accepts it**.
- Open **My Bookings** (or the tracking page) and tap **Cancel booking**.
- Choose a reason, or pick **Other** and type your own.

## When you cannot cancel
As soon as **even one** worker has accepted a bulk or multi-worker booking, the whole booking is locked and can no longer be cancelled from the app.
- Workers who accepted have reserved their time, so we cannot withdraw the job on their behalf.
- For a genuine problem after acceptance, contact Support and we will review it with you.

## Cancellation charges
**There is no cancellation charge** for cancelling before a worker accepts.

## Refunds
- Wallet money used on the booking is returned to your wallet immediately.
- Amounts paid online are refunded by our team to the original payment method, usually within 5–7 working days.

## Frequent cancellations
We record the reason for every cancellation. A pattern of repeated cancellations may be reviewed by our team.`

const LABOUR = `## Job offers
You can **accept or ignore** any job offer. Ignoring an offer has no penalty.

## If a customer cancels
Customers can cancel only **before** a worker accepts. If a job offer disappears from your screen, the customer cancelled or another worker took it. There is nothing you need to do.

## After you accept
Once you accept a job, the customer can no longer cancel it. Please keep your commitment:
- Reach the customer on time and share the Start OTP only at the location.
- If a genuine emergency stops you, contact Support as early as possible so a replacement can be arranged.

## Cancellation charges
**There is no cancellation fee** for customers, and no fixed penalty for workers. Repeated no-shows or last-minute drop-outs, however, can reduce your priority and may lead to suspension.`

export const CANCELLATION_POLICY_CONTENT = {
  customer: CUSTOMER,
  contractor: CONTRACTOR,
  labour: LABOUR,
}
