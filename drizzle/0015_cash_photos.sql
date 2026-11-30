CREATE TABLE "cash_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"closing_id" uuid NOT NULL,
	"path" text NOT NULL,
	"size" integer NOT NULL,
	"uploaded_by" uuid,
	"attached_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_photos_path_unique" UNIQUE("path")
);
--> statement-breakpoint
ALTER TABLE "cash_photos" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "cash_photos" ADD CONSTRAINT "cash_photos_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_photos" ADD CONSTRAINT "cash_photos_closing_id_cash_closings_id_fk" FOREIGN KEY ("closing_id") REFERENCES "public"."cash_closings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_photos" ADD CONSTRAINT "cash_photos_uploaded_by_employees_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cash_photos_closing_idx" ON "cash_photos" USING btree ("closing_id");