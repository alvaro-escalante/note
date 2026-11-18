CREATE TABLE "sync_operations" (
	"user_id" uuid NOT NULL,
	"op_id" uuid NOT NULL,
	"digest" text NOT NULL,
	"applied" boolean NOT NULL,
	"message" text,
	CONSTRAINT "sync_operations_user_id_op_id_pk" PRIMARY KEY("user_id","op_id")
);
--> statement-breakpoint
ALTER TABLE "sync_operations" ADD CONSTRAINT "sync_operations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;