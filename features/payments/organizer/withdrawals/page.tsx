import { redirect } from "next/navigation";

export default function OrganizerWithdrawalsRedirect() {
  redirect("/organizer/payout-settings");
}
