export type ReviewStatusCode = "not_submitted" | "pending" | "verified" | "rejected" | "suspended";
export type ReviewStatusLabel = "Not yet submitted" | "Pending" | "Approved" | "Rejected" | "Suspended";

const labels: Record<ReviewStatusCode, ReviewStatusLabel> = {
  not_submitted: "Not yet submitted",
  pending: "Pending",
  verified: "Approved",
  rejected: "Rejected",
  suspended: "Suspended",
};

const tones: Record<ReviewStatusLabel, { borderColor: string; backgroundColor: string; color: string }> = {
  "Not yet submitted": { borderColor: "#E4E4E1", backgroundColor: "#F7F7F5", color: "#5A5A5A" },
  Pending: { borderColor: "#F2D28F", backgroundColor: "#FFF7E6", color: "#8A5A00" },
  Approved: { borderColor: "#B9D8C5", backgroundColor: "#EAF5EE", color: "#187A45" },
  Rejected: { borderColor: "#F0C4C0", backgroundColor: "#FFF1F0", color: "#B42318" },
  Suspended: { borderColor: "#E4E4E1", backgroundColor: "#F7F7F5", color: "#5A5A5A" },
};

export function reviewStatusLabel(status: ReviewStatusCode): ReviewStatusLabel {
  return labels[status];
}

export function ReviewStatusBadge({ status }: { status: ReviewStatusLabel }) {
  return (
    <span className="status-badge" style={tones[status]}>
      {status}
    </span>
  );
}
