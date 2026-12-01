CREATE TABLE "cash_receive_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"date" date NOT NULL,
	"shift_id" uuid,
	"amount" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cash_receive_attempts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "cash_closings" ADD COLUMN "previous_closing_id" uuid;--> statement-breakpoint
ALTER TABLE "cash_receive_attempts" ADD CONSTRAINT "cash_receive_attempts_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_receive_attempts" ADD CONSTRAINT "cash_receive_attempts_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_receive_attempts" ADD CONSTRAINT "cash_receive_attempts_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cash_receive_attempts_employee_date_idx" ON "cash_receive_attempts" USING btree ("employee_id","date");--> statement-breakpoint
ALTER TABLE "cash_closings" ADD CONSTRAINT "cash_closings_previous_closing_id_cash_closings_id_fk" FOREIGN KEY ("previous_closing_id") REFERENCES "public"."cash_closings"("id") ON DELETE set null ON UPDATE no action;