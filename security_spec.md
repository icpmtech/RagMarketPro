# Security Specification (TDD) - RAG application

This specification maps the Zero-Trust security invariants, validation blueprints, and includes the "Dirty Dozen" malicious payload tests to satisfy the rigorous security rules requirements.

## 1. Data Invariants

1. **UserDocument Invariants**:
   - A document can only be created by an authenticated user.
   - The `userId` of the document MUST exactly match the `request.auth.uid`.
   - The document ID MUST match `isValidId` parameters.
   - Once uploaded, `userId` and `createdAt` are IMMUTABLE.

2. **DocumentChunk Invariants**:
   - Chunks can only be created as subcollections of a document.
   - Access to chunks is derived from the parent document's ownership (`userId == request.auth.uid`).
   - Deep nested queries on collections must strictly filter by `userId` to prevent any cross-tenant data leaks.

3. **ChatSession Invariants**:
   - Chat sessions belong to a single authenticated user.
   - A user cannot read or write to other users' Chat Sessions.
   - Chat title and `documentId` can only be altered by the owner.

4. **ChatMessage Invariants**:
   - Messages are sub-entities of `ChatSession` files.
   - Read/write access is derived from the master `ChatSession` owner logic.

---

## 2. The "Dirty Dozen" Malicious Payloads

The following malicious payloads must be rejected by `firestore.rules`.

### Attack 1: User Profile & Identity Spoofing (Documents Collection)
*Motive*: Write a document assigning it to another user's ID to poison their dashboard.

```json
{
  "id": "malicious_doc_1",
  "name": "poison.txt",
  "userId": "another_regular_user_123",
  "size": 1024,
  "type": "text/plain",
  "chunkCount": 3,
  "uploadedAt": "2026-06-10T12:00:00Z"
}
```
*Expected Result*: `PERMISSION_DENIED` - UID in payload does not match requester UID.

---

### Attack 2: Immutable Field Tampering (Documents Collection)
*Motive*: Attempt to modify the `userId` on update to bypass security boundaries.

```json
// Existing Document
{ "id": "doc_abc", "name": "my_notes.txt", "userId": "attacker_456", "size": 100 }
// Update Payload trying to hijack another user's document
{ "id": "doc_abc", "name": "my_notes.txt", "userId": "victim_789", "size": 100 }
```
*Expected Result*: `PERMISSION_DENIED` - Attempt to mutate the immutable field `userId`.

---

### Attack 11: Document ID Poisoning / Injection Attack
*Motive*: Inject massive string or strange characters into path parameters to cause resource depletion or memory exhaustion.

```json
// Path: /documents/LONG_JUNK_RANDOM_CHARACTER_STRING_OF_8000_BYTES
{ "name": "evil", "userId": "attacker", "size": 10, "type": "txt", "chunkCount": 0 }
```
*Expected Result*: `PERMISSION_DENIED` - Failing ID regex and length constraints.

---

### Attack 12: No-Check Blanket Retrieval (Scraping)
*Motive*: Read all document chunks belonging to other users.

```javascript
// Client-side query without filters:
getDocs(collectionGroup(db, 'chunks'))
```
*Expected Result*: `PERMISSION_DENIED` - Security rules mandate filtering list operations based on active user UID (`resource.data.userId == request.auth.uid`).

---

## 3. Test Runner Design

Theoretical test specifications for testing the above "Dirty Dozen":

```typescript
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';

describe("Zero-Trust RAG Security Audit", () => {
  it("rejects identity spoofing on document creation", async () => {
    const db = await getContext("attacker_auth_id");
    const docRef = db.collection("documents").doc("any_doc_id");
    await assertFails(docRef.set({
      id: "any_doc_id",
      name: "hijacked.txt",
      userId: "victim_auth_id",
      size: 1000,
      type: "text/plain",
      chunkCount: 1,
      uploadedAt: new Date()
    }));
  });
});
```
