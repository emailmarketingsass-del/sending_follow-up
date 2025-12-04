require("dotenv").config();
const express = require("express");
const bodyParser = require("body-parser");
const fs = require("fs");
const path = require("path");
const nodemailer = require("nodemailer");
const schedule = require("node-schedule");

const DB_PATH = path.join(__dirname, "db.json");

const app = express();
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, "public")));

const PORT = process.env.PORT || 3000;

// configure nodemailer
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT || "587", 10),
  secure: false,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

// helper to read/write DB
function readDB() {
  try {
    return JSON.parse(fs.readFileSync(DB_PATH));
  } catch (e) {
    return { followUps: [] };
  }
}
function writeDB(db) {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}

// in-memory map of scheduled jobs so we can cancel
const scheduledJobs = new Map();

function scheduleFollowUp(fu) {
  const when = new Date(fu.scheduledAt);
  if (when <= new Date()) return; // past date — skip scheduling

  const job = schedule.scheduleJob(when, async function () {
    try {
      console.log("Sending scheduled follow-up", fu.id);
      // send follow-up as a reply to mainMessageId
      const mailOptions = {
        from: process.env.FROM_EMAIL,
        to: fu.to,
        subject: fu.subject.startsWith("Re:")
          ? fu.subject
          : `Re: ${fu.subject}`,
        text: fu.body,
        headers: {
          "In-Reply-To": fu.mainMessageId,
          References: fu.mainMessageId,
        },
      };
      const info = await transporter.sendMail(mailOptions);
      console.log("Follow-up sent:", info.messageId);
      // mark sent in DB
      const db = readDB();
      const idx = db.followUps.findIndex((x) => x.id === fu.id);
      if (idx !== -1) {
        db.followUps[idx].sent = true;
        db.followUps[idx].sentAt = new Date().toISOString();
        db.followUps[idx].sentMessageId = info.messageId;
        writeDB(db);
      }
      scheduledJobs.delete(fu.id);
    } catch (err) {
      console.error("Error sending follow-up", err);
    }
  });

  scheduledJobs.set(fu.id, job);
}

// on server start, schedule pending follow-ups
(function initScheduling() {
  const db = readDB();
  for (const fu of db.followUps) {
    if (!fu.sent) scheduleFollowUp(fu);
  }
})();

// send main email (and register follow-ups)
app.post("/api/send", async (req, res) => {
  try {
    const { to, subject, body, followUps } = req.body;
    if (!to || !subject || !body)
      return res.status(400).json({ error: "to, subject and body required" });

    // send main email
    const mainMail = {
      from: process.env.FROM_EMAIL,
      to,
      subject,
      text: body,
    };

    const info = await transporter.sendMail(mainMail);
    const mainMessageId = info.messageId; // save this and reuse in follow-ups

    // store follow-ups in DB and schedule
    const db = readDB();
    const created = [];
    if (Array.isArray(followUps)) {
      for (const f of followUps) {
        const id = `fu_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const fuObj = {
          id,
          to,
          subject,
          body: f.body || "",
          scheduledAt: f.scheduledAt,
          mainMessageId,
          createdAt: new Date().toISOString(),
          sent: false,
        };
        db.followUps.push(fuObj);
        scheduleFollowUp(fuObj);
        created.push(fuObj);
      }
      writeDB(db);
    }

    res.json({ ok: true, messageId: mainMessageId, scheduled: created });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || "internal error" });
  }
});

// list follow-ups
app.get("/api/followups", (req, res) => {
  const db = readDB();
  res.json(db.followUps);
});

// cancel follow-up
app.delete("/api/followups/:id", (req, res) => {
  const id = req.params.id;
  const db = readDB();
  const idx = db.followUps.findIndex((x) => x.id === id);
  if (idx === -1) return res.status(404).json({ error: "not found" });

  // cancel scheduled job if exists
  const job = scheduledJobs.get(id);
  if (job) job.cancel();
  scheduledJobs.delete(id);

  db.followUps.splice(idx, 1);
  writeDB(db);
  res.json({ ok: true });
});

app.listen(PORT, () => console.log(`Server listening on ${PORT}`));
