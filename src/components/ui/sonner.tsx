import { Toaster as Sonner } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group sonner-item group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg !items-start !max-w-[min(420px,calc(100vw-24px))] !w-full !h-auto !whitespace-normal !break-words",
          title: "!whitespace-normal !break-words [overflow-wrap:anywhere] !leading-snug",
          description:
            "group-[.sonner-item]:text-muted-foreground !whitespace-normal !break-words [overflow-wrap:anywhere]",
          actionButton: "group-[.sonner-item]:bg-primary group-[.sonner-item]:text-primary-foreground",
          cancelButton: "group-[.sonner-item]:bg-muted group-[.sonner-item]:text-muted-foreground",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
