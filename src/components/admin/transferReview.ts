// The Approve / Reject wiring for a bank transfer, in one place.
//
// It is used by two screens — the order's own page, and the quick-review drawer on the Orders
// list — and the old Transfers page said it plainly: two places to click Approve would mean two
// copies of the wiring, and one of them would drift. So there is one copy, and both screens
// only supply the markup it binds to.
//
// The markup contract, inside `controls`:
//   [data-approve]         button
//   [data-reject]          button
//   [data-reject-reason]   text input — required to reject, emailed to the buyer
//   [data-review-status]   element that shows progress and errors
// and `controls.dataset.transferId` names the transfer. It is read when a button is CLICKED,
// not when this runs, because the drawer is bound once and pointed at a different transfer
// each time it opens.
//
// Bind on load, directly — NOT from an `astro:page-load` listener. That event is dispatched by
// Astro's ClientRouter, and AdminLayout deliberately ships none: the panel is plain multi-page
// navigation, so nothing on an admin page ever fires it. (The order page used to copy the
// public site's idiom and Approve was a button that did nothing at all.)
import { actions } from 'astro:actions';

export interface ReviewBinding {
  /** The order total as shown to the admin ("6.00"), read when Approve is clicked. A function
   *  so the drawer can answer for whichever order is open. */
  orderTotal: () => string;
}

export function bindReviewControls(controls: HTMLElement, binding: ReviewBinding): void {
  const approve = controls.querySelector<HTMLButtonElement>('[data-approve]')!;
  const reject = controls.querySelector<HTMLButtonElement>('[data-reject]')!;
  const reason = controls.querySelector<HTMLInputElement>('[data-reject-reason]')!;
  const status = controls.querySelector<HTMLElement>('[data-review-status]')!;

  /** Both buttons stay disabled after a decision lands: the row has been reviewed and the
   *  page is now stale, so re-clicking could only produce a confusing error. */
  function lock(message: string) {
    approve.disabled = true;
    reject.disabled = true;
    status.textContent = message;
  }

  function unlock(message: string) {
    approve.disabled = false;
    reject.disabled = false;
    status.textContent = message;
  }

  approve.addEventListener('click', async () => {
    // A transfer is money changing hands on someone's word, and it is not reversible from this
    // panel — worth one deliberate keystroke.
    if (!window.confirm(`Approve this transfer and release the downloads for $${binding.orderTotal()}?`)) return;

    lock('Approving…');
    const { data, error } = await actions.admin.approveTransfer({ transferId: controls.dataset.transferId! });
    if (error) return unlock(error.message ?? 'Something went wrong.');

    lock(data?.alreadyPaid ? 'Order was already paid — queue cleared.' : 'Approved. Downloads sent.');
    window.location.reload();
  });

  reject.addEventListener('click', async () => {
    const text = reason.value.trim();
    // Checked here as well as in the action so the admin is told what is missing instead of
    // meeting a schema error after a round trip.
    if (text.length < 3) {
      reason.focus();
      return unlock('Write a reason — the buyer receives it.');
    }

    lock('Rejecting…');
    const { error } = await actions.admin.rejectTransfer({ transferId: controls.dataset.transferId!, reason: text });
    if (error) return unlock(error.message ?? 'Something went wrong.');

    lock('Rejected. The buyer has been told why.');
    window.location.reload();
  });
}
