-- Additive tables only. No changes to existing rows or published content.
CREATE TABLE "CommunityPoll" (
  "postId" TEXT PRIMARY KEY NOT NULL REFERENCES "Post"("id") ON DELETE CASCADE,
  "options" TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE "CommunityVote" (
  "postId" TEXT NOT NULL REFERENCES "CommunityPoll"("postId") ON DELETE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "choice" INTEGER NOT NULL CHECK ("choice" BETWEEN 0 AND 4),
  PRIMARY KEY ("postId", "userId")
);
--> statement-breakpoint
CREATE TABLE "CommunityReaction" (
  "postId" TEXT NOT NULL REFERENCES "Post"("id") ON DELETE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "reaction" TEXT NOT NULL CHECK ("reaction" IN ('idea','thanks','applause')),
  PRIMARY KEY ("postId", "userId")
);
--> statement-breakpoint
CREATE TABLE "ProjectRating" (
  "projectId" TEXT NOT NULL REFERENCES "Project"("id") ON DELETE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "rating" INTEGER NOT NULL CHECK ("rating" BETWEEN 1 AND 5),
  PRIMARY KEY ("projectId", "userId")
);
--> statement-breakpoint
CREATE TABLE "ChatPresence" (
  "userId" TEXT PRIMARY KEY NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "seenAt" INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE "MemberHome" (
  "userId" TEXT PRIMARY KEY NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "focus" TEXT NOT NULL CHECK ("focus" IN ('learn','connect','build','explore')),
  "introDone" INTEGER NOT NULL DEFAULT 0
);
