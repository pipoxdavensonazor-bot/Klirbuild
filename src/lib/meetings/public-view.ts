/**
 * Vues minimales renvoyées par les routes publiques (/api/public/live/*,
 * /api/public/client-live/*). Elles ne contiennent JAMAIS le shareToken,
 * le companyId, les clientIds, les rôles autorisés ni l'identifiant de l'hôte :
 * seulement ce dont la page publique a besoin (titre, statut, chemins publics).
 */

type LiveLike = {
  id: string;
  title?: string;
  status: string;
  audience: string;
  slug: string;
  startedAt: string | null;
  endedAt: string | null;
  recordingUrl?: string;
  createdAt: string;
};

export type PublicLiveView = {
  id: string;
  title?: string;
  status: string;
  audience: string;
  startedAt: string | null;
  endedAt: string | null;
  recordingUrl?: string;
  createdAt: string;
  publicPath?: string;
};

export function publicLiveView(live: LiveLike): PublicLiveView {
  return {
    id: live.id,
    title: live.title,
    status: live.status,
    audience: live.audience,
    startedAt: live.startedAt,
    endedAt: live.endedAt,
    recordingUrl: live.recordingUrl,
    createdAt: live.createdAt,
    // Le slug n'est exposé que pour les lives publics (déjà dans l'URL publique).
    publicPath: live.audience === "public" ? `/live/${live.slug}` : undefined,
  };
}

type MeetingLike = {
  id: string;
  title: string;
  status: string;
  audience: string;
  slug: string;
  hostName?: string;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
};

export type PublicMeetingView = {
  id: string;
  title: string;
  status: string;
  audience: string;
  hostName?: string;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
  publicPath?: string;
};

export function publicMeetingView(meeting: MeetingLike): PublicMeetingView {
  return {
    id: meeting.id,
    title: meeting.title,
    status: meeting.status,
    audience: meeting.audience,
    hostName: meeting.hostName,
    startsAt: meeting.startsAt,
    endsAt: meeting.endsAt,
    createdAt: meeting.createdAt,
    publicPath: meeting.audience === "public" ? `/live/${meeting.slug}` : undefined,
  };
}

type FeedPostLike = {
  id: string;
  authorName: string;
  body: string;
  audience: string;
  recordingUrl?: string;
  createdAt: string;
  live?: {
    id: string;
    status: string;
    slug: string;
    audience: string;
    recordingUrl?: string;
  } | null;
};

export type PublicFeedPostView = {
  id: string;
  authorName: string;
  body: string;
  audience: string;
  recordingUrl?: string;
  createdAt: string;
  live: {
    id: string;
    status: string;
    audience: string;
    recordingUrl?: string;
    publicPath?: string;
  } | null;
};

/** Publication du fil client sans companyId, authorId, rôles, clientIds ni shareToken. */
export function publicFeedPostView(post: FeedPostLike): PublicFeedPostView {
  return {
    id: post.id,
    authorName: post.authorName,
    body: post.body,
    audience: post.audience,
    recordingUrl: post.recordingUrl,
    createdAt: post.createdAt,
    live: post.live
      ? {
          id: post.live.id,
          status: post.live.status,
          audience: post.live.audience,
          recordingUrl: post.live.recordingUrl,
          publicPath:
            post.live.audience === "public" ? `/live/${post.live.slug}` : undefined,
        }
      : null,
  };
}
