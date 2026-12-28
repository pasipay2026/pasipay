interface Env {
  PASIPAY_ORIGIN: string;
  CRON_SECRET: string;
}

const requiredJobs = [
  "/api/v1/operations/maintenance",
  "/api/v1/operations/efris-invoices",
];

export default {
  async scheduled(_controller: unknown, env: Env) {
    if (!env.PASIPAY_ORIGIN || !env.CRON_SECRET) {
      throw new Error("PASIPAY_ORIGIN and CRON_SECRET must be configured for scheduled jobs.");
    }

    const results = await Promise.all(requiredJobs.map(async (path) => {
      const response = await fetch(new URL(path, env.PASIPAY_ORIGIN), {
        method: "POST",
        headers: { Authorization: `Bearer ${env.CRON_SECRET}` },
      });
      if (!response.ok) {
        console.error("Scheduled PasiPay job failed", { path, status: response.status });
      }
      return response.ok;
    }));

    if (results.some((success) => !success)) {
      throw new Error("One or more scheduled PasiPay jobs failed.");
    }
  },
};
