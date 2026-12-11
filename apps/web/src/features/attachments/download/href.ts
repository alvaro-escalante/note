const publicId = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

export const attachmentHref = (id: string) =>
  publicId.test(id) ? `/attachments/${id}` : undefined;
