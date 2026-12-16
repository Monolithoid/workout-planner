import { describe, expect, it } from "vitest";
import { setup } from "./helpers.js";

const equipment = {
  barKg: 6,
  plates: [{ kg: 4, count: 4 }, { kg: 1, count: 2 }],
  items: [{ name: "Test bench", category: "bench_support", quantity: 1 }],
};

describe("homes", () => {
  it("creates, lists, reads, updates and deletes a home", async () => {
    const { as } = await setup();
    const a = as("a@example.org");
    const created = await a.post("/api/homes", { name: "Place one", equipment });
    expect(created.status).toBe(201);
    expect(created.json.role).toBe("owner");
    expect((await a.get("/api/homes")).json.homes).toHaveLength(1);
    const id = created.json.id;
    expect((await a.get(`/api/homes/${id}`)).json.equipment.plates[0].kg).toBe(4);
    const upd = await a.put(`/api/homes/${id}`, { name: "Place one", equipment: { ...equipment, items: [] } });
    expect(upd.json.equipment.items).toEqual([]);
    expect((await a.del(`/api/homes/${id}`)).status).toBe(204);
    expect((await a.get(`/api/homes/${id}`)).status).toBe(404);
  });

  it("rejects an invalid equipment document", async () => {
    const { as } = await setup();
    const r = await as("a@example.org").post("/api/homes", { name: "X", equipment: { plates: [], items: [{ name: "x", category: "nope", quantity: 1 }] } });
    expect(r.status).toBe(400);
  });

  it("hides a home from someone it is not shared with (404, not 403)", async () => {
    const { as } = await setup();
    const id = (await as("a@example.org").post("/api/homes", { name: "Mine", equipment })).json.id;
    const b = as("b@example.org");
    expect((await b.get(`/api/homes/${id}`)).status).toBe(404);
    expect((await b.put(`/api/homes/${id}`, { name: "Mine", equipment })).status).toBe(404);
    expect((await b.del(`/api/homes/${id}`)).status).toBe(404);
    expect((await b.get("/api/homes")).json.homes).toEqual([]);
  });

  it("shares with an existing user, who can edit equipment but not rename or delete", async () => {
    const { as } = await setup();
    const a = as("a@example.org");
    const b = as("b@example.org");
    await b.get("/api/homes"); // b has an account
    const id = (await a.post("/api/homes", { name: "Shared", equipment })).json.id;
    const shared = await a.post(`/api/homes/${id}/members`, { email: "b@example.org" });
    expect(shared.json.members.map((m: { email: string }) => m.email)).toEqual(["b@example.org"]);

    const list = (await b.get("/api/homes")).json.homes;
    expect(list).toEqual([expect.objectContaining({ id, role: "member" })]);
    const edit = await b.put(`/api/homes/${id}`, { name: "Shared", equipment: { ...equipment, plates: [] } });
    expect(edit.status).toBe(200);
    expect((await a.get(`/api/homes/${id}`)).json.equipment.plates).toEqual([]);
    expect((await b.put(`/api/homes/${id}`, { name: "Renamed", equipment })).status).toBe(403);
    expect((await b.del(`/api/homes/${id}`)).status).toBe(403);
    expect((await b.post(`/api/homes/${id}/members`, { email: "a@example.org" })).status).toBe(403);
  });

  it("refuses to share with someone who has no account, or with the owner", async () => {
    const { as } = await setup();
    const a = as("a@example.org");
    const id = (await a.post("/api/homes", { name: "H", equipment })).json.id;
    expect((await a.post(`/api/homes/${id}/members`, { email: "ghost@example.org" })).json.error).toBe("unknown_user");
    expect((await a.post(`/api/homes/${id}/members`, { email: "a@example.org" })).status).toBe(400);
  });

  it("lets the owner remove a member and a member leave", async () => {
    const { as } = await setup();
    const a = as("a@example.org");
    const b = as("b@example.org");
    await b.get("/api/homes"); // b has an account
    const bId = (await a.post("/api/homes", { name: "H", equipment })).json.id;
    await a.post(`/api/homes/${bId}/members`, { email: "b@example.org" });
    const memberUserId = (await a.get(`/api/homes/${bId}`)).json.members[0].userId;
    expect((await b.del(`/api/homes/${bId}/members/${memberUserId}`)).status).toBe(204); // leaves
    expect((await b.get(`/api/homes/${bId}`)).status).toBe(404);
    await a.post(`/api/homes/${bId}/members`, { email: "b@example.org" });
    expect((await a.del(`/api/homes/${bId}/members/${memberUserId}`)).status).toBe(204);
    expect((await b.get(`/api/homes/${bId}`)).status).toBe(404);
  });
});
