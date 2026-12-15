const LINK_LIFETIME_MS = 31 * 24 * 60 * 60 * 1000;

interface GuestAnswer {
    id: string;
    displayName: string;
    answer: string;
    identityLabel: 'Name unverified';
}

interface GuestLink {
    expiresAt: number;
    submission?: GuestAnswer;
}

interface GuestAnswerOptions {
    question: string;
    approvedAnswer: string;
    getWorkspaceMember: (request: Request) => Promise<string | null> | string | null;
    now?: () => number;
}

const json = (body: object, status = 200) =>
    Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

async function readObject(request: Request): Promise<Record<string, unknown>> {
    const body: unknown = await request.json().catch(() => null);
    return body && typeof body === 'object' && !Array.isArray(body)
        ? body as Record<string, unknown>
        : {};
}

/**
 * In-memory HTTP handler for one question in the Fieldnote sandbox. The host supplies the
 * workspace member ID from its authenticated session. Guest access uses a per-question link.
 */
export function createGuestAnswerHandler({
    question,
    approvedAnswer,
    getWorkspaceMember,
    now = Date.now,
}: GuestAnswerOptions): (request: Request) => Promise<Response> {
    const links = new Map<string, GuestLink>();
    let adoptedAnswer: (GuestAnswer & { adoptedBy: string }) | undefined;

    function usableLink(token: string): GuestLink | undefined {
        const link = links.get(token);
        if (!link || link.submission || adoptedAnswer || now() >= link.expiresAt) return undefined;
        return link;
    }

    async function handleGuest(request: Request, token: string): Promise<Response> {
        if (request.method === 'GET') {
            return usableLink(token) ? json({ question }) : json({ error: 'This link is unavailable.' }, 410);
        }
        if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

        const body = await readObject(request);
        const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
        const answer = typeof body.answer === 'string' ? body.answer.trim() : '';

        // Check and consume in the same synchronous step after reading the request body.
        const link = usableLink(token);
        if (!link) return json({ error: 'This link is unavailable.' }, 410);
        if (!displayName || displayName.length > 100 || !answer || answer.length > 1000) {
            return json({ error: 'Enter a name and answer within the length limits.' }, 400);
        }

        link.submission = { id: crypto.randomUUID(), displayName, answer, identityLabel: 'Name unverified' };
        return json({ displayName, identityLabel: link.submission.identityLabel }, 201);
    }

    function submittedAnswers(): GuestAnswer[] {
        return [...links.values()].flatMap(link => link.submission ? [link.submission] : []);
    }

    return async function handle(request) {
        const url = new URL(request.url);
        const guestToken = /^\/guest\/([^/]+)$/.exec(url.pathname)?.[1];
        if (guestToken) return handleGuest(request, guestToken);

        const route = request.method + ' ' + url.pathname;
        if (!['GET /question', 'POST /question/guest-links', 'POST /question/adopt'].includes(route)) {
            return json({ error: 'Not found.' }, 404);
        }
        const memberId = await getWorkspaceMember(request);
        if (!memberId) return Response.redirect(new URL('/sign-in', url), 303);

        if (route === 'GET /question') {
            return json({ question, approvedAnswer, adoptedAnswer, submittedAnswers: submittedAnswers() });
        }
        if (route === 'POST /question/guest-links') {
            if (adoptedAnswer) return json({ error: 'This question has been settled.' }, 409);

            const token = crypto.randomUUID();
            const expiresAt = now() + LINK_LIFETIME_MS;
            links.set(token, { expiresAt });
            return json({ path: '/guest/' + token, expiresAt }, 201);
        }

        const { answerId } = await readObject(request);
        if (adoptedAnswer) return json({ error: 'This question has been settled.' }, 409);
        const submission = submittedAnswers().find(answer => answer.id === answerId);
        if (!submission) return json({ error: 'Guest answer not found.' }, 404);

        adoptedAnswer = { ...submission, adoptedBy: memberId };
        return json({ approvedAnswer, adoptedAnswer });
    };
}
