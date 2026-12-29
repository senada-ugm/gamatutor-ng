CREATE TABLE "slide_deck_progress" (
	"id" text PRIMARY KEY NOT NULL,
	"course_id" text NOT NULL,
	"user_id" text NOT NULL,
	"furthest_module_id" text,
	"furthest_module_idx" integer DEFAULT 0 NOT NULL,
	"last_module_id" text,
	"last_slide_id" text,
	"last_slide_index" integer DEFAULT 0 NOT NULL,
	"grading_answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "slide_deck_progress" ADD CONSTRAINT "slide_deck_progress_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "slide_deck_progress_user_course_idx" ON "slide_deck_progress" USING btree ("user_id","course_id");--> statement-breakpoint
CREATE INDEX "slide_deck_progress_course_idx" ON "slide_deck_progress" USING btree ("course_id");