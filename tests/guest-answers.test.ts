import { describe, expect, it } from 'vitest';
import { createGuestAnswerHandler } from '../src/guest-answers/handler.js';

const START = Date.UTC(2026, 11, 15);
const THIRTY_ONE_DAYS = 31 * 24 * 60 * 60 * 1000;
const APPROVED = 'Keep the existing report.';
const REPLY = { displayName: 'Alex', answer: 'Include the canopy measurements.' };

function setup() {
    let now = START;
    const hostSessions = new WeakMap<Request, string>();
    const handle = createGuestAnswerHandler({
        question: 'What should the report include?',
        approvedAnswer: APPROVED,
        getWorkspaceMember: request => hostSessions.get(request) ?? null,
        now: () => now,
    });

    function request(path: string, method = 'GET', member = false, body?: object) {
        const req = new Request('https://fieldnote.example' + path, {
            method,
            ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}),
        });
        if (member) hostSessions.set(req, 'editor-1');
        return handle(req);
    }

    async function issueLink(): Promise<string> {
        const response = await request('/question/guest-links', 'POST', true);
        expect(response.status).toBe(201);
        return (await response.json()).path;
    }

    return { request, issueLink, setTime: (time: number) => { now = time; } };
}

describe('guest answers over HTTP', () => {
    it('sends an ordinary signed-out visitor to sign-in and only opens issued guest links', async () => {
        const { request, issueLink } = setup();
        const ordinary = await request('/question');
        expect(ordinary.status).toBe(303);
        expect(ordinary.headers.get('Location')).toBe('https://fieldnote.example/sign-in');
        expect((await request('/question/guest-links', 'POST')).status).toBe(303);
        expect((await request('/guest/unissued')).status).toBe(410);

        const guest = await request(await issueLink());
        expect(guest.status).toBe(200);
        expect(await guest.json()).toEqual({ question: 'What should the report include?' });
    });

    it('accepts one valid answer even if submissions race and labels the name in both views', async () => {
        const { request, issueLink } = setup();
        const path = await issueLink();
        expect((await request(path, 'POST', false, { ...REPLY, displayName: ' ' })).status).toBe(400);

        const replies = await Promise.all([
            request(path, 'POST', false, REPLY),
            request(path, 'POST', false, { ...REPLY, answer: 'A second answer.' }),
        ]);
        expect(replies.map(response => response.status).sort()).toEqual([201, 410]);
        const accepted = replies.find(response => response.status === 201);
        expect(await accepted?.json()).toEqual({ displayName: 'Alex', identityLabel: 'Name unverified' });
        expect((await request(path)).status).toBe(410);
        expect((await request(path, 'POST', false, REPLY)).status).toBe(410);

        const review = await (await request('/question', 'GET', true)).json();
        expect(review.submittedAnswers).toHaveLength(1);
        expect(review.submittedAnswers[0]).toMatchObject({ displayName: 'Alex', identityLabel: 'Name unverified' });
        const followUp = await issueLink();
        expect(followUp).not.toBe(path);
        expect((await request(followUp, 'POST', false, REPLY)).status).toBe(201);
    });

    it('requires an authenticated member to adopt and leaves the approved proposal alone', async () => {
        const { request, issueLink } = setup();
        const path = await issueLink();
        const openLink = await issueLink();
        await request(path, 'POST', false, REPLY);

        const before = await (await request('/question', 'GET', true)).json();
        expect(before.approvedAnswer).toBe(APPROVED);
        expect(before.adoptedAnswer).toBeUndefined();
        const payload = { answerId: before.submittedAnswers[0].id };
        expect((await request('/question/adopt', 'POST', false, payload)).status).toBe(303);

        const adoption = await request('/question/adopt', 'POST', true, payload);
        expect(await adoption.json()).toMatchObject({
            approvedAnswer: APPROVED,
            adoptedAnswer: { ...REPLY, identityLabel: 'Name unverified', adoptedBy: 'editor-1' },
        });
        expect((await request(openLink, 'POST', false, REPLY)).status).toBe(410);
    });

    it('closes guest reads and writes at the 31-day boundary without storing a reply', async () => {
        const { request, issueLink, setTime } = setup();
        const path = await issueLink();
        setTime(START + THIRTY_ONE_DAYS - 1);
        expect((await request(path)).status).toBe(200);

        setTime(START + THIRTY_ONE_DAYS);
        expect((await request(path)).status).toBe(410);
        expect((await request(path, 'POST', false, REPLY)).status).toBe(410);
        const review = await (await request('/question', 'GET', true)).json();
        expect(review.submittedAnswers).toEqual([]);
    });
});
