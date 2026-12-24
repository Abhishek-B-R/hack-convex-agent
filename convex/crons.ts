import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("start due checks", { minutes: 5 }, internal.checker.dispatchDue, {});

export default crons;
