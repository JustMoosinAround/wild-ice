// Wild Ice "Ice Log" worker: routing only. See docs/superpowers/specs/2026-11-20-ice-log-design.md.
import { bootstrap, invite, join, me, redeem, revoke } from "./auth.js";
import { HttpError, json, preflight, withCors } from "./http.js";
import { getExport, getPhoto, getPhotoThumb, getVideo, postReport } from "./reports.js";
import { readPage } from "./readpage.js";
import { postComment } from "./comments.js";
import { getLake, latestReports } from "./lakes.js";
import { getReview, postPref, recentPhotos, reviewComment, reviewPhoto, reviewReport } from "./review.js";
import { scheduled } from "./cron.js";
import { getStats, ping, tally } from "./stats.js";
import { getFeed, getSkater, postKudos } from "./feed.js";
import { hideReply, listReplies, postFeedReply } from "./replies.js";
import { getCalibration, postCalibration } from "./calibration.js";
import { getHeat } from "./tracks.js";
import { flag, getThread, hidePost, listFlags, listSections, listThreads, modThread, postReply, postThread, vote } from "./forum.js";
import { deleteComment, deletePhoto, getLakeEdits, postOwnerSpot, putLakeEdit } from "./owner.js";
import { getSpots, hideSpot, postSpot } from "./spots.js";
import { getMuni, putMuni } from "./muni.js";
import { resolveLink } from "./links.js";
import { forgot, login, loginInfo, ownerReset, reset, setLogin, signup } from "./login.js";
import { stravaActivities, stravaConnect, stravaDisconnect, stravaPoints, stravaStatus } from "./strava.js";
import { deleteSaved, getSaved, getSkated, postSaved } from "./saved.js";
import { deleteMe, deleteMyDevice, deleteReport, deleteReportMedia, getAvatar, myDevices, myExport, myInvite, myReports,
  postMyPhoto, putMe } from "./account.js";

const ROUTES = [
  ["POST", /^\/api\/bootstrap$/, bootstrap],
  ["POST", /^\/api\/invites\/redeem$/, redeem],
  ["POST", /^\/api\/join$/, join],
  ["POST", /^\/api\/signup$/, signup],
  ["POST", /^\/api\/login$/, login],
  ["GET", /^\/api\/me\/login$/, loginInfo],
  ["POST", /^\/api\/me\/login$/, setLogin],
  ["POST", /^\/api\/password\/forgot$/, forgot],
  ["POST", /^\/api\/password\/reset$/, reset],
  ["POST", /^\/api\/friends\/([\w-]+)\/reset-link$/, ownerReset],
  ["POST", /^\/api\/ping$/, ping],
  ["POST", /^\/api\/tally$/, tally],
  ["GET", /^\/api\/stats$/, getStats],
  ["GET", /^\/api\/feed$/, getFeed],
  ["GET", /^\/api\/replies$/, listReplies],
  ["POST", /^\/api\/replies$/, postFeedReply],
  ["POST", /^\/api\/replies\/([\w-]{1,80})\/hide$/, hideReply],
  ["GET", /^\/api\/skaters\/([0-9a-f]{10})$/, getSkater],
  ["GET", /^\/api\/lake-edits$/, getLakeEdits],
  ["GET", /^\/api\/heat$/, getHeat],
  ["GET", /^\/api\/forum$/, listThreads],
  ["POST", /^\/api\/forum$/, postThread],
  ["POST", /^\/api\/forum\/vote\/([0-9a-f]{12})$/, vote],
  ["GET", /^\/api\/forum\/sections$/, listSections],
  ["GET", /^\/api\/forum\/flags$/, listFlags],
  ["POST", /^\/api\/forum\/flag\/([0-9a-f]{12})$/, flag],
  ["POST", /^\/api\/forum\/posts\/([0-9a-f]{12})\/hide$/, hidePost],
  ["GET", /^\/api\/forum\/([0-9a-f]{12})$/, getThread],
  ["POST", /^\/api\/forum\/([0-9a-f]{12})\/replies$/, postReply],
  ["POST", /^\/api\/forum\/([0-9a-f]{12})\/mod$/, modThread],
  ["POST", /^\/api\/calibration$/, postCalibration],
  ["GET", /^\/api\/calibration$/, getCalibration],
  ["PUT", /^\/api\/owner\/lakes\/([\w-]+)$/, putLakeEdit],
  ["DELETE", /^\/api\/owner\/photos\/([\w-]+)$/, deletePhoto],
  ["DELETE", /^\/api\/owner\/comments\/([\w-]+)$/, deleteComment],
  ["POST", /^\/api\/owner\/spots$/, postOwnerSpot],
  ["PUT", /^\/api\/owner\/muni$/, putMuni],
  ["GET", /^\/api\/muni$/, getMuni],
  ["GET", /^\/api\/photos-recent$/, recentPhotos],
  ["GET", /^\/api\/spots$/, getSpots],
  ["GET", /^\/api\/resolve-link$/, resolveLink],
  ["GET", /^\/api\/strava$/, stravaStatus],
  ["POST", /^\/api\/strava\/connect$/, stravaConnect],
  ["DELETE", /^\/api\/strava$/, stravaDisconnect],
  ["GET", /^\/api\/strava\/activities$/, stravaActivities],
  ["GET", /^\/api\/strava\/activities\/(\d{1,20})\/points$/, stravaPoints],
  ["POST", /^\/api\/spots$/, postSpot],
  ["POST", /^\/api\/spots\/(s[0-9a-f]{12})\/hide$/, hideSpot],
  ["POST", /^\/api\/reports\/([\w-]+)\/kudos$/, postKudos],
  ["GET", /^\/api\/me$/, me],
  ["POST", /^\/api\/invites$/, invite],
  ["POST", /^\/api\/friends\/([\w-]+)\/revoke$/, revoke],
  ["POST", /^\/api\/reports$/, postReport],
  ["POST", /^\/api\/read-page$/, readPage],
  ["GET", /^\/api\/photos\/([\w-]+)$/, getPhoto],
  ["GET", /^\/api\/photos\/([\w-]+)\/thumb$/, getPhotoThumb],
  ["GET", /^\/api\/videos\/([\w-]+)$/, getVideo],
  ["GET", /^\/api\/export$/, getExport],
  ["POST", /^\/api\/comments$/, postComment],
  ["GET", /^\/api\/lakes-latest$/, latestReports],
  ["GET", /^\/api\/lakes\/([\w-]+)$/, getLake],
  ["GET", /^\/api\/review$/, getReview],
  ["POST", /^\/api\/review\/comments\/([\w-]+)$/, reviewComment],
  ["POST", /^\/api\/review\/photos\/([\w-]+)$/, reviewPhoto],
  ["POST", /^\/api\/review\/reports\/([\w-]+)$/, reviewReport],
  ["POST", /^\/api\/prefs$/, postPref],
  ["GET", /^\/api\/saved$/, getSaved],
  ["POST", /^\/api\/saved$/, postSaved],
  ["DELETE", /^\/api\/saved\/([\w-]+)$/, deleteSaved],
  ["GET", /^\/api\/me\/skated$/, getSkated],
  ["PUT", /^\/api\/me$/, putMe],
  ["POST", /^\/api\/me\/photo$/, postMyPhoto],
  ["GET", /^\/api\/avatars\/([\w-]+)$/, getAvatar],
  ["GET", /^\/api\/me\/reports$/, myReports],
  ["DELETE", /^\/api\/reports\/([\w-]+)$/, deleteReport],
  ["DELETE", /^\/api\/reports\/([\w-]+)\/(photo|video)$/, deleteReportMedia],
  ["GET", /^\/api\/me\/devices$/, myDevices],
  ["DELETE", /^\/api\/me\/devices\/([\w-]+)$/, deleteMyDevice],
  ["POST", /^\/api\/me\/invite$/, myInvite],
  ["GET", /^\/api\/me\/export$/, myExport],
  ["POST", /^\/api\/me\/delete$/, deleteMe],
];

async function route(request, env, ctx) {
  const { pathname } = new URL(request.url);
  for (const [method, pattern, handler] of ROUTES) {
    const m = pathname.match(pattern);
    if (m && request.method === method) return handler(env, request, ...m.slice(1), ctx);
  }
  throw new HttpError(404, "Not found");
}

export default {
  scheduled,
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") return preflight(request, env);
    let response;
    try {
      response = await route(request, env, ctx);
    } catch (err) {
      if (err instanceof HttpError) response = json({ error: err.message }, err.status);
      else {
        console.error("unhandled", err && err.stack);
        response = json({ error: "Something went wrong" }, 500);
      }
    }
    return withCors(response, request, env);
  },
};
