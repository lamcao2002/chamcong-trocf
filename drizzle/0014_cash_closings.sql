CREATE TYPE "public"."cash_closing_status" AS ENUM('received', 'submitted', 'confirmed', 'returned');--> statement-breakpoint
CREATE TABLE "cash_closing_counts" (
	"closing_id" uuid NOT NULL,
	"denomination" integer NOT NULL,
	"notes" integer NOT NULL,
	CONSTRAINT "cash_closing_counts_closing_id_denomination_pk" PRIMARY KEY("closing_id","denomination")
);
--> statement-breakpoint
ALTER TABLE "cash_closing_counts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "cash_closings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"date" date NOT NULL,
	"shift_id" uuid,
	"shift_name" text NOT NULL,
	"receiver_id" uuid,
	"received_at" timestamp with time zone NOT NULL,
	"opening_expected" bigint,
	"opening" bigint NOT NULL,
	"opening_note" text,
	"closer_id" uuid,
	"closed_at" timestamp with time zone,
	"cash_revenue" bigint,
	"transfer_revenue" bigint,
	"expense_total" bigint,
	"expected" bigint,
	"counted" bigint,
	"diff" bigint,
	"envelope" bigint DEFAULT 0 NOT NULL,
	"envelope_collected_by" uuid,
	"envelope_collected_at" timestamp with time zone,
	"note" text,
	"photo_count" integer DEFAULT 0 NOT NULL,
	"status" "cash_closing_status" DEFAULT 'received' NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_closings_company_date_shift_unique" UNIQUE NULLS NOT DISTINCT("company_id","date","shift_id"),
	CONSTRAINT "cash_closings_envelope_range" CHECK ("cash_closings"."envelope" >= 0)
);
--> statement-breakpoint
ALTER TABLE "cash_closings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "cash_expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"closing_id" uuid NOT NULL,
	"amount" bigint NOT NULL,
	"reason" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cash_expenses" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "cash_closing_counts" ADD CONSTRAINT "cash_closing_counts_closing_id_cash_closings_id_fk" FOREIGN KEY ("closing_id") REFERENCES "public"."cash_closings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_closings" ADD CONSTRAINT "cash_closings_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_closings" ADD CONSTRAINT "cash_closings_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_closings" ADD CONSTRAINT "cash_closings_receiver_id_employees_id_fk" FOREIGN KEY ("receiver_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_closings" ADD CONSTRAINT "cash_closings_closer_id_employees_id_fk" FOREIGN KEY ("closer_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_closings" ADD CONSTRAINT "cash_closings_envelope_collected_by_employees_id_fk" FOREIGN KEY ("envelope_collected_by") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_closings" ADD CONSTRAINT "cash_closings_reviewed_by_employees_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_expenses" ADD CONSTRAINT "cash_expenses_closing_id_cash_closings_id_fk" FOREIGN KEY ("closing_id") REFERENCES "public"."cash_closings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cash_closings_company_closed_idx" ON "cash_closings" USING btree ("company_id","closed_at");--> statement-breakpoint
CREATE INDEX "cash_expenses_closing_idx" ON "cash_expenses" USING btree ("closing_id");