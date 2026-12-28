/* Where feedback and requests to add a hospital are sent, for both sections of the app. */
window.CONTACT = {
  email: 'victorianclaimsapp@gmail.com',
  feedbackLink() {
    return `mailto:${this.email}?subject=${encodeURIComponent('Vic Claims app – feedback')}`
      + `&body=${encodeURIComponent("Hi,\n\nWhat happened, or what would you change?\n\n\nPhone and iOS version (if it's a problem):\n\nThanks")}`;
  },
};
