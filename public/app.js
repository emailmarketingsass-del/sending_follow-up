async function fetchScheduled() {
  const res = await fetch("/api/followups");
  const list = await res.json();
  const ul = document.getElementById("scheduledList");
  ul.innerHTML = "";
  for (const fu of list) {
    const li = document.createElement("li");
    li.innerHTML = `<strong>${fu.scheduledAt}</strong> — ${fu.body.slice(
      0,
      80
    )} ${fu.sent ? '<span class="small">(sent)</span>' : ""} <button data-id="${
      fu.id
    }" class="del">Cancel</button>`;
    ul.appendChild(li);
  }
  document.querySelectorAll(".del").forEach((btn) =>
    btn.addEventListener("click", async (e) => {
      const id = e.target.dataset.id;
      await fetch("/api/followups/" + id, { method: "DELETE" });
      fetchScheduled();
    })
  );
}

function addFollowUpUI() {
  const container = document.getElementById("followups");
  const div = document.createElement("div");
  div.className = "fu";
  div.innerHTML = `
    <label>When: <input type="datetime-local" class="fu-date" required /></label>
    <label>Body: <textarea class="fu-body" rows="3"></textarea></label>
    <button type="button" class="remove">Remove</button>
  `;
  container.appendChild(div);
  div.querySelector(".remove").addEventListener("click", () => div.remove());
}

document.getElementById("addFu").addEventListener("click", addFollowUpUI);
addFollowUpUI(); // one by default

document.getElementById("sendForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const to = document.getElementById("to").value;
  const subject = document.getElementById("subject").value;
  const body = document.getElementById("body").value;
  const fus = [];
  document.querySelectorAll(".fu").forEach((el) => {
    const date = el.querySelector(".fu-date").value;
    const bodyFu = el.querySelector(".fu-body").value;
    if (date)
      fus.push({ scheduledAt: new Date(date).toISOString(), body: bodyFu });
  });
  const res = await fetch("/api/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ to, subject, body, followUps: fus }),
  });
  const data = await res.json();
  if (data.ok) {
    alert("Main email sent and follow-ups scheduled (if any)");
    fetchScheduled();
  } else {
    alert("Error: " + (data.error || JSON.stringify(data)));
  }
});

// load scheduled on start
fetchScheduled();
